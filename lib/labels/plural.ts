/** « 1 match », « 2 matchs » : le pluriel commence à 2 (0 reste au singulier). */
export function plural(count: number, one: string, many: string = `${one}s`): string {
  return `${count} ${count > 1 ? many : one}`;
}
