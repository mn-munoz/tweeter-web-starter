// AI-assisted: see AI-ATTRIBUTION.md
import { DynamoDAOFactory } from "../../model/dao/dynamo/DynamoDAOFactory";
import { UpdateFeedMessage } from "../../model/dao/QueueDAO";
import { StatusService } from "../../model/service/StatusService";
import { SqsEvent } from "../SqsEvent";

// The least time one message may take. A message holds FOLLOWERS_PER_FEED_MESSAGE
// (50) followers, so each copy of this lambda writes at most 50 feed rows a
// second. With MaximumConcurrency 2 in template.yaml that is 100 writes a
// second: the feed table's 100 WCU (each feed item is under 1 KB, so 1 WCU).
// Change these numbers together, or the writes outrun the table and throttle.
const MIN_MILLIS_PER_MESSAGE = 1000;

// Reads updateFeedQueue. Each message is one page of followers: the status is
// written into each of their feeds. Throwing makes SQS deliver the message
// again (and after 5 failures move it to updateFeedDLQ). Repeating the work is
// safe: rewriting a feed row stores the same item again.
export const handler = async (event: SqsEvent): Promise<void> => {
  const statusService = new StatusService(new DynamoDAOFactory());

  for (const record of event.Records) {
    const startTimeMillis = Date.now();

    const message: UpdateFeedMessage = JSON.parse(record.body);
    await statusService.updateFeeds(message.status, message.followerAliases);

    // Wait out the rest of the message's time, so writes stay at the table's
    // rate instead of being throttled and retried. SQS gives this copy no new
    // message until the handler returns, so this paces even with BatchSize 1.
    const elapsedTime = Date.now() - startTimeMillis;
    if (elapsedTime < MIN_MILLIS_PER_MESSAGE) {
      await new Promise<void>((resolve) => setTimeout(resolve, MIN_MILLIS_PER_MESSAGE - elapsedTime));
    }
  }
};
