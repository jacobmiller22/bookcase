export interface ClockPort {
  nowIso(): string;
}

export interface IdGeneratorPort {
  nextId(): string;
}
