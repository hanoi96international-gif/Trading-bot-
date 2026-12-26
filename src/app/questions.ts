/** Questions to the user, one after the other: pages send several at once, and the browser has several pages. */
export class Questions {
  private last: Promise<unknown> = Promise.resolve();

  ask(question: () => Promise<void>): Promise<void> {
    const run = this.last.then(question);
    this.last = run.catch(() => undefined);
    return run;
  }
}
