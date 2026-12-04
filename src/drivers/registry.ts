import { ez1Driver } from './apsystems-ez1.ts';
import { deyeDriver } from './deye.ts';
import { evccDriver } from './evcc.ts';
import { froniusDriver } from './fronius.ts';
import { hm2mqttDriver } from './hm2mqtt.ts';
import { httpJsonDriver } from './http-json.ts';
import { marstekLocalDriver } from './marstek-local.ts';
import { mqttTopicDriver } from './mqtt-topic.ts';
import { openDtuDriver } from './opendtu.ts';
import { shellyDriver } from './shelly.ts';
import { tasmotaDriver } from './tasmota.ts';
import type { SourceDriver } from './types.ts';
import { zendureDriver } from './zendure.ts';

// Drivers are part of the image, never downloaded at runtime (docs/68).
// Order = order in the UI: whole-house systems, batteries, micro inverters,
// meters and plugs, then the generic drivers.
export const DRIVERS: Record<string, SourceDriver<any>> = {
  [evccDriver.id]: evccDriver,
  [froniusDriver.id]: froniusDriver,
  [marstekLocalDriver.id]: marstekLocalDriver,
  [hm2mqttDriver.id]: hm2mqttDriver,
  [zendureDriver.id]: zendureDriver,
  [ez1Driver.id]: ez1Driver,
  [openDtuDriver.id]: openDtuDriver,
  [deyeDriver.id]: deyeDriver,
  [shellyDriver.id]: shellyDriver,
  [tasmotaDriver.id]: tasmotaDriver,
  [httpJsonDriver.id]: httpJsonDriver,
  [mqttTopicDriver.id]: mqttTopicDriver,
};

export function getDriver(id: string): SourceDriver<any> | undefined {
  return DRIVERS[id];
}
