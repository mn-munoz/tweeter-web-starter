// AI-assisted: see AI-ATTRIBUTION.md

// The parts of the event SQS passes to a lambda that the queue workers use.
// (The full type is in @types/aws-lambda, which this project doesn't depend on.)
export interface SqsRecord {
  readonly messageId: string;
  readonly body: string;
}

export interface SqsEvent {
  readonly Records: SqsRecord[];
}
