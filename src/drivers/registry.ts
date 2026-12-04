import { ez1Driver } from './apsystems-ez1.ts';
import { evccDriver } from './evcc.ts';
import { hm2mqttDriver } from './hm2mqtt.ts';
import { httpJsonDriver } from './http-json.ts';
import { marstekLocalDriver } from './marstek-local.ts';
import { mqttTopicDriver } from './mqtt-topic.ts';
import { openDtuDriver } from './opendtu.ts';
import type { SourceDriver } from './types.ts';

// Drivers are part of the image, never downloaded at runtime (docs/68).
// Order = order in the UI.
export const DRIVERS: Record<string, SourceDriver<any>> = {
  [evccDriver.id]: evccDriver,
  [marstekLocalDriver.id]: marstekLocalDriver,
  [hm2mqttDriver.id]: hm2mqttDriver,
  [ez1Driver.id]: ez1Driver,
  [openDtuDriver.id]: openDtuDriver,
  [httpJsonDriver.id]: httpJsonDriver,
  [mqttTopicDriver.id]: mqttTopicDriver,
};

export function getDriver(id: string): SourceDriver<any> | undefined {
  return DRIVERS[id];
}
