let cardUidCounter = 0;

export function nextCardUid(): string {
  return `c_${cardUidCounter++}`;
}

export function reserveCardUids(next: number): void {
  cardUidCounter = Math.max(cardUidCounter, next);
}
