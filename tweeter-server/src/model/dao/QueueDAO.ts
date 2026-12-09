// AI-assisted: see AI-ATTRIBUTION.md
import { StoredStatus } from "./StatusDAO";

// Sent when a status is posted. The worker that reads it looks up the
// author's followers and splits them into UpdateFeedMessages.
export interface PostStatusMessage {
  readonly status: StoredStatus;
}

// One page of followers whose feeds should receive the status.
export interface UpdateFeedMessage {
  readonly status: StoredStatus;
  readonly followerAliases: string[];
}

// A message queue that carries one kind of message. Services use it to hand
// work off to be done later, without knowing which queue service is behind it.
export interface QueueDAO<T> {
  send(message: T): Promise<void>;
}
