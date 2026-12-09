// AI-assisted: see AI-ATTRIBUTION.md
import "isomorphic-fetch";
import { anything, instance, mock, verify, when } from "@typestrong/ts-mockito";
import { AuthToken, Status, User } from "tweeter-shared";
import { ServerFacade } from "../../src/network/ServerFacade";
import { PostStatusPresenter, PostStatusView } from "../../src/presenter/PostStatusPresenter";
import {
  INTEGRATION_TIMEOUT_MS,
  TestSession,
  logoutAll,
  registerTestUser,
} from "../network/integrationTestData";

// Integration test: posts a status through the real presenter, client service
// and deployed server, then reads the author's story back from the server.
jest.setTimeout(INTEGRATION_TIMEOUT_MS);

const SUCCESS_MESSAGE = "Status posted!";

describe("Posting a status", () => {
  const serverFacade = new ServerFacade();
  const sessions: TestSession[] = [];

  let user: User;
  let authToken: AuthToken;
  let mockView: PostStatusView;
  let presenter: PostStatusPresenter;

  // A new user on every run, so their story holds only the status this test posts.
  beforeAll(async () => {
    const registered = await registerTestUser(serverFacade, "poster");
    sessions.push(registered);

    // 1. Log the user in.
    [user, authToken] = await serverFacade.login({
      alias: registered.user.alias,
      password: "password",
    });
    sessions.push({ user, authToken });
  });

  afterAll(async () => {
    await logoutAll(serverFacade, sessions);
  });

  beforeEach(() => {
    mockView = mock<PostStatusView>();
    when(mockView.displayInfoMessage(anything(), anything())).thenReturn("toast-id");
    presenter = new PostStatusPresenter(instance(mockView));
  });

  it("appends the posted status to the user's story", async () => {
    const post = `Integration test post ${Date.now()}`;

    // 2. Post the status through the presenter.
    const before = Date.now();
    await presenter.submitPost(post, user, authToken);
    const after = Date.now();

    // 3. The user was told it worked, and saw no error.
    verify(mockView.displayInfoMessage(SUCCESS_MESSAGE, 2000)).once();
    verify(mockView.displayErrorMessage(anything())).never();

    // 4. The story, read back from the server, holds the status with the right details.
    const [story, hasMore] = await serverFacade.getMoreStoryItems({
      token: authToken.token,
      userAlias: user.alias,
      pageSize: 10,
      lastItem: null,
    });

    expect(story).toHaveLength(1);
    expect(hasMore).toBe(false);

    const status: Status = story[0];
    expect(status.post).toBe(post);
    expect(status.user.equals(user)).toBe(true);
    expect(status.user.firstName).toBe(user.firstName);
    expect(status.user.lastName).toBe(user.lastName);
    expect(status.user.imageUrl).toBe(user.imageUrl);
    // The presenter stamps the status with Date.now() while posting.
    expect(status.timestamp).toBeGreaterThanOrEqual(before);
    expect(status.timestamp).toBeLessThanOrEqual(after);
  });
});
