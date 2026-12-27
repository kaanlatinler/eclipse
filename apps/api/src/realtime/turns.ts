/** Runs work for the same person one after another, and for different people at once. */
export class Turns {
  private readonly last = new Map<string, Promise<void>>();

  /** People who have work running or waiting. */
  get busy(): Iterable<string> {
    return this.last.keys();
  }

  async take<Result>(people: readonly string[], run: () => Promise<Result>): Promise<Result> {
    const earlier = Promise.all(people.map((person) => this.last.get(person) ?? Promise.resolve()));
    const work = earlier.then(run);
    const done = work.then(
      () => undefined,
      () => undefined,
    );
    for (const person of people) this.last.set(person, done);
    try {
      return await work;
    } finally {
      for (const person of people) if (this.last.get(person) === done) this.last.delete(person);
    }
  }
}
