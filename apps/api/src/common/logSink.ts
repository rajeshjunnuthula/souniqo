/** The few logging calls the catalog needs. Nest's Logger fits it; tests pass a recorder. */
export interface LogSink {
  warn(message: string): void;
  error(message: string): void;
}
