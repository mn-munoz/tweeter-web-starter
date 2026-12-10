// AI-assisted: see AI-ATTRIBUTION.md
import { StatusDto, UserDto } from "tweeter-shared";
import { DAOFactory } from "../dao/DAOFactory";
import { DataPage } from "../dao/DataPage";
import { PostStatusMessage, QueueDAO, UpdateFeedMessage } from "../dao/QueueDAO";
import { StatusDAO, StoredStatus } from "../dao/StatusDAO";
import { UserDAO } from "../dao/UserDAO";
import { AuthorizationService } from "./AuthorizationService";
import { AuthorizedService } from "./AuthorizedService";
import { badRequest, unauthorized } from "./ServiceErrors";

// Followers per UpdateFeedMessage: 2 batch writes of 25. UpdateFeedsLambda
// spends at least one second on each message, and two copies of it run at
// once, so feeds are written at 100 rows a second: the feed table's 100 WCU.
// Change this together with MIN_MILLIS_PER_MESSAGE in UpdateFeedsLambda and
// MaximumConcurrency in template.yaml.
const FOLLOWERS_PER_FEED_MESSAGE = 50;

// Returns a page of aliases of the users who follow userAlias.
export type FollowerPageFunction = (
  userAlias: string,
  pageSize: number,
  lastFollowerAlias: string | null,
) => Promise<DataPage<string>>;

export class StatusService extends AuthorizedService {
  private readonly userDAO: UserDAO;
  private readonly storyDAO: StatusDAO;
  private readonly feedDAO: StatusDAO;
  private readonly postStatusQueue: QueueDAO<PostStatusMessage>;
  private readonly updateFeedQueue: QueueDAO<UpdateFeedMessage>;

  // authorizationService is optional (see AuthorizedService).
  public constructor(
    daoFactory: DAOFactory,
    authorizationService?: AuthorizationService,
  ) {
    super(daoFactory, authorizationService);
    this.userDAO = daoFactory.getUserDAO();
    this.storyDAO = daoFactory.getStoryDAO();
    this.feedDAO = daoFactory.getFeedDAO();
    this.postStatusQueue = daoFactory.getPostStatusQueue();
    this.updateFeedQueue = daoFactory.getUpdateFeedQueue();
  }

  // Shared by the story and feed lists: authorizes, loads a page of stored
  // statuses from statusDAO, then attaches each status's author.
  private async loadStatusPage(
    authToken: string,
    userAlias: string,
    pageSize: number,
    lastItem: StatusDto | null,
    statusDAO: StatusDAO,
  ): Promise<[StatusDto[], boolean]> {
    await this.authorize(authToken);
    const page = await statusDAO.getPage(userAlias, pageSize, lastItem?.timestamp ?? null);

    // One batch read for all authors on the page (a story has just one).
    const authors = await this.userDAO.getUsers(page.items.map((status) => status.authorAlias));
    const authorsByAlias = new Map<string, UserDto>(authors.map((user) => [user.alias, user]));

    const statuses: StatusDto[] = [];
    for (const stored of page.items) {
      const author = authorsByAlias.get(stored.authorAlias);
      if (author !== undefined) {
        statuses.push({ post: stored.post, user: author, timestamp: stored.timestamp });
      }
    }
    return [statuses, page.hasMore];
  }

  public async loadMoreFeedItems(
    authToken: string,
    userAlias: string,
    pageSize: number,
    lastItem: StatusDto | null,
  ): Promise<[StatusDto[], boolean]> {
    return this.loadStatusPage(authToken, userAlias, pageSize, lastItem, this.feedDAO);
  }

  public async loadMoreStoryItems(
    authToken: string,
    userAlias: string,
    pageSize: number,
    lastItem: StatusDto | null,
  ): Promise<[StatusDto[], boolean]> {
    return this.loadStatusPage(authToken, userAlias, pageSize, lastItem, this.storyDAO);
  }

  public async postStatus(
    authToken: string,
    newStatus: StatusDto,
  ): Promise<void> {
    const currentAlias = await this.authorize(authToken);

    // Users may only post as themselves.
    if (newStatus?.user?.alias !== currentAlias) {
      throw unauthorized("You can only post statuses as yourself");
    }
    if (!newStatus.post || newStatus.post.trim() === "") {
      throw badRequest("A status cannot be empty");
    }
    if (typeof newStatus.timestamp !== "number") {
      throw badRequest("A status needs a numeric timestamp");
    }

    const stored: StoredStatus = {
      post: newStatus.post,
      authorAlias: currentAlias,
      timestamp: newStatus.timestamp,
    };
    await this.storyDAO.put(currentAlias, stored);

    // Writing every follower's feed can take far longer than the author should
    // wait, so it is handed to a queue and done asynchronously.
    await this.postStatusQueue.send({ status: stored });
  }

  // Called by the postStatusQueue worker, not by a client, so there is no auth
  // token to check: postStatus already authorized the author. Reads the
  // author's followers one page at a time with getFollowerPage (the worker
  // passes FollowService's, which owns follow data) and queues a feed update
  // for each page, so no lambda holds all 10,000+ followers at once.
  public async enqueueFeedUpdates(status: StoredStatus, getFollowerPage: FollowerPageFunction): Promise<void> {
    let lastFollower: string | null = null;
    let hasMore = true;

    while (hasMore) {
      const page: DataPage<string> = await getFollowerPage(
        status.authorAlias,
        FOLLOWERS_PER_FEED_MESSAGE,
        lastFollower,
      );
      if (page.items.length > 0) {
        await this.updateFeedQueue.send({ status, followerAliases: page.items });
        lastFollower = page.items[page.items.length - 1];
      }
      hasMore = page.hasMore && page.items.length > 0;
    }
  }

  // Called by the updateFeedQueue worker (no auth token, as above). Writes the
  // status into the feed of each follower in one page.
  public async updateFeeds(status: StoredStatus, followerAliases: string[]): Promise<void> {
    if (followerAliases.length > 0) {
      await this.feedDAO.batchPut(followerAliases, status);
    }
  }
}
