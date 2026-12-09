// AI-assisted: see AI-ATTRIBUTION.md
import { DynamoDAOFactory } from "../../model/dao/dynamo/DynamoDAOFactory";
import { PostStatusMessage } from "../../model/dao/QueueDAO";
import { FollowService } from "../../model/service/FollowService";
import { StatusService } from "../../model/service/StatusService";
import { SqsEvent } from "../SqsEvent";

// Reads postStatusQueue. For each new status, reads the author's followers a
// page at a time through FollowService and puts one UpdateFeedMessage per page
// on updateFeedQueue.
// Throwing makes SQS deliver the message again (and after 5 failures move it
// to postStatusDLQ). Repeating the work is safe: feed writes are idempotent.
export const handler = async (event: SqsEvent): Promise<void> => {
  const daoFactory = new DynamoDAOFactory();
  const followService = new FollowService(daoFactory);
  const statusService = new StatusService(daoFactory);

  for (const record of event.Records) {
    const message: PostStatusMessage = JSON.parse(record.body);
    await statusService.enqueueFeedUpdates(message.status, (alias, pageSize, lastAlias) =>
      followService.getFollowerAliasPage(alias, pageSize, lastAlias),
    );
  }
};
