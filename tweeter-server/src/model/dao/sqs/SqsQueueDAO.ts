// AI-assisted: see AI-ATTRIBUTION.md
import { SendMessageCommand, SQSClient } from "@aws-sdk/client-sqs";
import { QueueDAO } from "../QueueDAO";

const REGION = "us-east-1";

// One client shared by every queue (created once per lambda container).
const client = new SQSClient({ region: REGION });

// Sends each message to an SQS queue as JSON. The queue URL is read from an
// environment variable that template.yaml sets on the lambda.
export class SqsQueueDAO<T> implements QueueDAO<T> {
  public constructor(private readonly queueUrlEnvVar: string) {}

  public async send(message: T): Promise<void> {
    await client.send(
      new SendMessageCommand({
        QueueUrl: this.queueUrl(),
        MessageBody: JSON.stringify(message),
      }),
    );
  }

  // Looked up when sending rather than in the constructor: the factory creates
  // the queues for every service, including lambdas that never send messages.
  private queueUrl(): string {
    const url = process.env[this.queueUrlEnvVar];
    if (!url) {
      throw new Error(`Environment variable ${this.queueUrlEnvVar} is not set`);
    }
    return url;
  }
}
