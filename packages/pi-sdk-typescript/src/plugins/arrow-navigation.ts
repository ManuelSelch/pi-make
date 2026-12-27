/** Find the next eligible row for a vertical arrow key, wrapping once. A current index of -1 means no row is active. */
export function nextArrowIndex(key: string, current: number, count: number, isEligible: (index: number) => boolean = () => true): number | undefined {
  if (key !== "ArrowDown" && key !== "ArrowUp") return;
  const step = key === "ArrowDown" ? 1 : -1;
  const start = current < 0 && step === -1 ? 0 : current;
  for (let offset = 1; offset <= count; offset++) {
    const index = (start + step * offset + count) % count;
    if (isEligible(index)) return index;
  }
}
