// AI-assisted: see AI-ATTRIBUTION.md
//
// Loads test data for the scalability requirements: creates COUNT test users
// who all follow TARGET, so TARGET has COUNT (or more) followers.
//
// Usage (from tweeter-server, with your AWS credentials configured):
//   npm run build
//   npm run populate -- @target [count]
//
// TARGET must already exist: register it in the app first. Test users get
// TARGET's profile image, and the password "password".
//
// Before running, raise the write capacity of the user table, the follow
// table AND its follow_index (e.g. to 200), and the read capacity of
// follow_index (e.g. to 50) for the final count. Turn them back down after.
//
// Safe to re-run: every write is a plain put of the same item, and TARGET's
// follower count is set from the follow table instead of being incremented.

import bcrypt from "bcryptjs";
import { QueryCommand, QueryCommandOutput, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { DynamoBase } from "../model/dao/dynamo/DynamoBase";
import { DynamoUserDAO } from "../model/dao/dynamo/DynamoUserDAO";

const DEFAULT_COUNT = 10000;
const TEST_PASSWORD = "password";
const ALIAS_PREFIX = "@testuser";
// Items per progress line (a multiple of the 25-item batch size).
const PROGRESS_EVERY = 1000;

// Gives the script DynamoBase's batch writing (chunks of 25, retrying items
// DynamoDB didn't write) for any table.
class TableWriter extends DynamoBase {
  public constructor(tableName: string) {
    super(tableName);
  }

  public async writeAll(label: string, items: Record<string, any>[]): Promise<void> {
    for (let i = 0; i < items.length; i += PROGRESS_EVERY) {
      await this.batchWriteChunked(items.slice(i, i + PROGRESS_EVERY));
      console.log(`  ${label}: ${Math.min(i + PROGRESS_EVERY, items.length)} / ${items.length}`);
    }
  }

  // Counts the followers of followeeAlias in follow_index.
  public async countFollowers(followeeAlias: string): Promise<number> {
    let count = 0;
    let startKey: Record<string, any> | undefined = undefined;
    do {
      const output: QueryCommandOutput = await this.client.send(
        new QueryCommand({
          TableName: this.tableName,
          IndexName: "follow_index",
          KeyConditionExpression: "followee_handle = :alias",
          ExpressionAttributeValues: { ":alias": followeeAlias },
          Select: "COUNT",
          ExclusiveStartKey: startKey,
        }),
      );
      count += output.Count ?? 0;
      startKey = output.LastEvaluatedKey;
    } while (startKey !== undefined);
    return count;
  }

  public async setFollowerCount(alias: string, count: number): Promise<void> {
    await this.client.send(
      new UpdateCommand({
        TableName: this.tableName,
        Key: { alias },
        UpdateExpression: "SET follower_count = :count",
        ExpressionAttributeValues: { ":count": count },
      }),
    );
  }
}

async function main(): Promise<void> {
  const target = normalizeAlias(process.argv[2] ?? "");
  const count = Number(process.argv[3] ?? DEFAULT_COUNT);
  if (target === "@" || !Number.isInteger(count) || count < 1) {
    console.error("Usage: npm run populate -- @target [count]");
    process.exit(1);
  }

  const targetUser = await new DynamoUserDAO().getUser(target);
  if (targetUser === null) {
    console.error(`User ${target} does not exist. Register it in the app first.`);
    process.exit(1);
  }

  // Hashing is deliberately slow, so hash once and share it.
  const passwordHash = await bcrypt.hash(TEST_PASSWORD, 10);
  const aliases = Array.from({ length: count }, (_, i) => `${ALIAS_PREFIX}${i + 1}`);

  // Attribute names match DynamoUserDAO and DynamoFollowDAO.
  const users = aliases.map((alias, i) => ({
    alias,
    first_name: "Test",
    last_name: `User${i + 1}`,
    image_url: targetUser.imageUrl,
    password_hash: passwordHash,
    follower_count: 0,
    followee_count: 1,
  }));
  const follows = aliases.map((alias) => ({
    follower_handle: alias,
    followee_handle: target,
  }));

  console.log(`Creating ${count} users who follow ${target}...`);
  const userTable = new TableWriter("user");
  const followTable = new TableWriter("follow");
  await userTable.writeAll("users", users);
  await followTable.writeAll("follows", follows);

  // follow_index is updated asynchronously, so give it a moment before counting.
  await new Promise((resolve) => setTimeout(resolve, 5000));
  const followerCount = await followTable.countFollowers(target);
  await userTable.setFollowerCount(target, followerCount);

  console.log(`Done. ${target} now has ${followerCount} followers.`);
  console.log(`Test users: ${aliases[0]} ... ${aliases[count - 1]}, password "${TEST_PASSWORD}".`);
}

// Same rule as UserService: aliases always start with "@".
function normalizeAlias(alias: string): string {
  const trimmed = alias.trim();
  return trimmed.startsWith("@") ? trimmed : "@" + trimmed;
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
