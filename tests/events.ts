/** ポインタやキーの出来事を起こす。Node にはマウスの Event がないため、項目を足して代える。 */
export function fire(target: EventTarget, type: string, fields: Record<string, unknown>): Event {
  const event = Object.assign(new Event(type, { cancelable: true }), fields);
  target.dispatchEvent(event);
  return event;
}
