// AI-assisted: see AI-ATTRIBUTION.md
import { DynamoDAOFactory } from "../../model/dao/dynamo/DynamoDAOFactory";
import { UpdateFeedMessage } from "../../model/dao/QueueDAO";
import { StatusService } from "../../model/service/StatusService";
import { SqsEvent } from "../SqsEvent";

// Reads updateFeedQueue. Each message is one page of followers: the status is
// written into each of their feeds. Throwing makes SQS deliver the message
// again (and after 5 failures move it to updateFeedDLQ). Repeating the work is
// safe: rewriting a feed row stores the same item again.
export const handler = async (event: SqsEvent): Promise<void> => {
  const statusService = new StatusService(new DynamoDAOFactory());

  for (const record of event.Records) {
    const message: UpdateFeedMessage = JSON.parse(record.body);
    await statusService.updateFeeds(message.status, message.followerAliases);
  }
};
