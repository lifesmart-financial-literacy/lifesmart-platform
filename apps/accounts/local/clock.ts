/**
 * Screenshots only match if the pages say the same thing every day. LOCAL_NOW starts this process's
 * clock (and so its in-process Postgres) at that moment, running ten times slower than real time,
 * so that "just now" stays true for the whole run. No two readings are the same, so that rows
 * always sort in the order they were made.
 */
const start = process.env.LOCAL_NOW ? Date.parse(process.env.LOCAL_NOW) : NaN;

if (!Number.isNaN(start)) {
  const Real = Date;
  const began = Real.now();
  let last = 0;
  const tick = (step: number) => (last = Math.max(last + step, start + (Real.now() - began) / 10));
  // Postgres asks often and keeps microseconds. A Date is made less often and keeps milliseconds.
  const now = () => tick(0.01);
  globalThis.Date = class extends Real {
    constructor(...args: [] | [string | number | Date]) {
      if (args.length) super(...args);
      else super(tick(1));
    }
    static override now = now;
  } as DateConstructor;
}
