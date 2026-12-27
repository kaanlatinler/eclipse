type Defined<T> = { [Key in keyof T]?: Exclude<T[Key], undefined> };

/** Keeps only the fields a partial update really names. */
export function withoutUndefined<T extends object>(changes: T): Defined<T> {
  return Object.fromEntries(
    Object.entries(changes).filter(([, value]) => value !== undefined),
  ) as Defined<T>;
}
