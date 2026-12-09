// AI-assisted: see AI-ATTRIBUTION.md
import { TweeterRequest, TweeterResponse } from "tweeter-shared";

// Shown instead of technical details when there is no useful server message.
const UNREACHABLE_MESSAGE = "Could not reach the server. Please check your connection and try again.";
const FALLBACK_MESSAGE = "Something went wrong. Please try again.";

export class ClientCommunicator {
  private SERVER_URL: string;

  public constructor(SERVER_URL: string) {
    this.SERVER_URL = SERVER_URL;
  }

  public async doPost<REQ extends TweeterRequest, RES extends TweeterResponse>(
    req: REQ | undefined,
    endpoint: string,
    headers?: Headers,
  ): Promise<RES> {
    if (headers && req) {
      headers.append("Content-type", "application/json");
    } else if (req) {
      headers = new Headers({
        "Content-type": "application/json",
      });
    }

    console.log(`The request body is '${JSON.stringify(req)}'`);

    const url = this.getUrl(endpoint);
    const params = this.getParams(
      "POST",
      headers,
      req ? JSON.stringify(req) : req,
    );

    console.log(`Fetching '${url}' with params '${JSON.stringify(params)}'`);

    let resp: Response;
    try {
      resp = await fetch(url, params);
    } catch (error) {
      // fetch only throws when the request never got a response (e.g. offline).
      console.error(error);
      throw new Error(UNREACHABLE_MESSAGE);
    }

    if (resp.ok) {
      // resp.json() returns Promise<any>, so there is no type checking on the response.
      const response: RES = await resp.json();
      return response;
    }

    throw new Error(await this.getErrorMessage(resp, endpoint));
  }

  // API Gateway error templates return { "error": "[tag] <message>" }. The tag
  // only selects the status code, so it is logged but not shown to the user.
  private async getErrorMessage(resp: Response, endpoint: string): Promise<string> {
    try {
      const body = await resp.json();
      console.error(`${endpoint} failed with status ${resp.status}: ${body.error}`);
      const message = String(body.error ?? "").replace(/^\[[a-z-]+\]\s*/, "");
      return message || FALLBACK_MESSAGE;
    } catch (error) {
      console.error(`${endpoint} failed with status ${resp.status}`, error);
      return FALLBACK_MESSAGE;
    }
  }

  private getUrl(endpoint: string): string {
    return this.SERVER_URL + endpoint;
  }

  private getParams(
    method: string,
    headers?: Headers,
    body?: BodyInit,
  ): RequestInit {
    const params: RequestInit = { method: method };

    if (headers) {
      params.headers = headers;
    }

    if (body) {
      params.body = body;
    }

    return params;
  }
}
