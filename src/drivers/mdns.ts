import { createSocket } from 'node:dgram';

const MDNS_ADDRESS = '224.0.0.251';
const MDNS_PORT = 5353;
const TYPE_A = 1;
const TYPE_PTR = 12;
const TYPE_TXT = 16;
const TYPE_SRV = 33;

export interface MdnsService {
  // Service type the instance answered for, e.g. '_shelly._tcp.local'.
  type: string;
  // Instance label without the type, e.g. 'shellyplusplugs-c4d8d5'.
  instance: string;
  address: string;
  port: number;
  txt: Record<string, string>;
}

interface DnsRecord {
  name: string;
  type: number;
  data: Buffer;
  // Offset of data in the whole packet, needed to follow name pointers.
  offset: number;
}

export function encodeQuery(types: string[]): Buffer {
  const header = Buffer.alloc(12);
  header.writeUInt16BE(types.length, 4);
  const questions = types.map((type) => {
    const labels = type.split('.').filter(Boolean).map((label) => Buffer.concat([Buffer.from([Buffer.byteLength(label)]), Buffer.from(label)]));
    const tail = Buffer.alloc(5);
    tail.writeUInt16BE(TYPE_PTR, 1);
    tail.writeUInt16BE(1, 3);
    return Buffer.concat([...labels, tail]);
  });
  return Buffer.concat([header, ...questions]);
}

function readName(packet: Buffer, start: number): { name: string; end: number } {
  const labels: string[] = [];
  let offset = start;
  let end = -1;
  for (let jumps = 0; jumps < 32; jumps++) {
    const length = packet[offset];
    if (length === undefined) throw new Error('truncated name');
    if (length === 0) {
      if (end < 0) end = offset + 1;
      return { name: labels.join('.'), end };
    }
    if ((length & 0xc0) === 0xc0) {
      if (end < 0) end = offset + 2;
      offset = packet.readUInt16BE(offset) & 0x3fff;
      continue;
    }
    labels.push(packet.toString('utf8', offset + 1, offset + 1 + length));
    offset += 1 + length;
  }
  throw new Error('name pointer loop');
}

export function decodeRecords(packet: Buffer): DnsRecord[] {
  const questions = packet.readUInt16BE(4);
  const total = packet.readUInt16BE(6) + packet.readUInt16BE(8) + packet.readUInt16BE(10);
  let offset = 12;
  for (let i = 0; i < questions; i++) offset = readName(packet, offset).end + 4;
  const records: DnsRecord[] = [];
  for (let i = 0; i < total; i++) {
    const { name, end } = readName(packet, offset);
    const type = packet.readUInt16BE(end);
    const length = packet.readUInt16BE(end + 8);
    const dataOffset = end + 10;
    records.push({ name: name.toLowerCase(), type, data: packet.subarray(dataOffset, dataOffset + length), offset: dataOffset });
    offset = dataOffset + length;
  }
  return records;
}

/** Turns all records of one or more answers into resolved service instances. */
export function servicesFrom(packets: Buffer[], types: string[]): MdnsService[] {
  const wanted = new Set(types.map((t) => t.toLowerCase()));
  const ptr: { type: string; instance: string }[] = [];
  const srv = new Map<string, { target: string; port: number }>();
  const txt = new Map<string, Record<string, string>>();
  const a = new Map<string, string>();
  for (const packet of packets) {
    let records: DnsRecord[];
    try {
      records = decodeRecords(packet);
    } catch {
      continue;
    }
    for (const r of records) {
      if (r.type === TYPE_PTR && wanted.has(r.name)) {
        ptr.push({ type: r.name, instance: readName(packet, r.offset).name });
      } else if (r.type === TYPE_SRV) {
        srv.set(r.name, { port: r.data.readUInt16BE(4), target: readName(packet, r.offset + 6).name.toLowerCase() });
      } else if (r.type === TYPE_A && r.data.length === 4) {
        a.set(r.name, [...r.data].join('.'));
      } else if (r.type === TYPE_TXT) {
        const entries: Record<string, string> = {};
        for (let o = 0; o < r.data.length; ) {
          const len = r.data[o]!;
          const [k, ...v] = r.data.toString('utf8', o + 1, o + 1 + len).split('=');
          if (k) entries[k.toLowerCase()] = v.join('=');
          o += 1 + len;
        }
        txt.set(r.name, entries);
      }
    }
  }
  const services = new Map<string, MdnsService>();
  for (const { type, instance } of ptr) {
    const key = instance.toLowerCase();
    const target = srv.get(key);
    const address = target ? a.get(target.target) : undefined;
    if (!target || !address) continue;
    services.set(key, {
      type,
      instance: instance.slice(0, instance.length - type.length - 1),
      address,
      port: target.port,
      txt: txt.get(key) ?? {},
    });
  }
  return [...services.values()];
}

/**
 * One-shot legacy query (RFC 6762, 6.7): asked from an ephemeral port,
 * responders answer by unicast, so no port 5353 binding is needed. Needs the
 * host network (compose.yaml), like the Marstek broadcast.
 */
export async function browse(types: string[], timeoutMs: number): Promise<MdnsService[]> {
  const socket = createSocket({ type: 'udp4', reuseAddr: true });
  const packets: Buffer[] = [];
  socket.on('message', (msg) => packets.push(msg));
  socket.on('error', () => {});
  await new Promise<void>((resolve) => socket.bind(0, () => resolve()));
  const query = encodeQuery(types);
  // Small Wi-Fi devices miss single queries; ask three times.
  const send = () => socket.send(query, MDNS_PORT, MDNS_ADDRESS);
  send();
  const retries = [timeoutMs / 4, timeoutMs / 2].map((at) => setTimeout(send, at));
  await new Promise((resolve) => setTimeout(resolve, timeoutMs));
  retries.forEach(clearTimeout);
  socket.close();
  return servicesFrom(packets, types);
}
