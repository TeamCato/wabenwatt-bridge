import { connect, type MqttClient } from 'mqtt';
import { redactUrl } from './http.ts';

export interface MqttOptions {
  brokerUrl: string;
  username?: string;
  password?: string;
}

export function normalizeBrokerUrl(input: string): string {
  const trimmed = input.trim();
  if (/^(mqtts?|wss?):\/\//i.test(trimmed)) return trimmed;
  return /:\d+$/.test(trimmed) ? `mqtt://${trimmed}` : `mqtt://${trimmed}:1883`;
}

/** Connects, subscribes and keeps reconnecting; while down, values just age. */
export function subscribe(
  options: MqttOptions,
  topics: string[],
  onMessage: (topic: string, payload: string) => void,
  log: (event: string, details?: Record<string, unknown>) => void,
): MqttClient {
  const url = normalizeBrokerUrl(options.brokerUrl);
  const client = connect(url, {
    username: options.username || undefined,
    password: options.password || undefined,
    reconnectPeriod: 5000,
    connectTimeout: 10_000,
  });
  client.on('connect', () => {
    log('mqtt_connected', { url: redactUrl(url) });
    client.subscribe(topics, (error) => {
      if (error) log('mqtt_subscribe_failed', { message: error.message });
    });
  });
  client.on('error', (error) => log('mqtt_error', { message: error.message }));
  client.on('message', (topic, payload) => onMessage(topic, payload.toString('utf8')));
  return client;
}

export function parsePayload(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}
