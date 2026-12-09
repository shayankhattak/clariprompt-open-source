/** Prevent account changes while content operations still own the current token and local store. */
export class AccountOperationGuard {
  private pending = 0;
  private changing = false;
  private readonly idleActions: (() => void)[] = [];
  private readonly cleanups = new Set<() => Promise<unknown> | void>();

  onChange(cleanup: () => Promise<unknown> | void): void {
    this.cleanups.add(cleanup);
  }

  /** Automatic revocation must not switch local databases beneath an already admitted operation. */
  afterOperations(work: () => void): void {
    if (!this.pending) work();
    else this.idleActions.push(work);
  }

  async run<T>(work: () => T | Promise<T>): Promise<T> {
    if (this.changing || this.idleActions.length) throw new Error('Your account is changing. Please wait and try again.');
    this.pending++;
    try { return await work(); }
    finally {
      this.pending--;
      if (!this.pending) this.idleActions.splice(0).forEach(action => action());
    }
  }

  async change<T>(work: () => T | Promise<T>): Promise<T> {
    if (this.changing || this.pending) throw new Error('Wait for the current operation to finish before changing accounts.');
    this.changing = true;
    try {
      await Promise.all([...this.cleanups].map(cleanup => cleanup()));
      return await work();
    } finally { this.changing = false; }
  }
}

export const accountOperations = new AccountOperationGuard();
