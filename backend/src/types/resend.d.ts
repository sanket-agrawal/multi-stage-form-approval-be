/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * Type declarations for the `resend` package.
 *
 * The Resend SDK ships `.d.cts` / `.d.mts` types that are not resolved
 * under `moduleResolution: "node"`. This ambient declaration provides
 * the subset of the API surface we use.
 */
declare module "resend" {
  interface SendEmailRequest {
    from: string;
    to: string | string[];
    subject: string;
    html?: string;
    text?: string;
    replyTo?: string;
    cc?: string | string[];
    bcc?: string | string[];
    headers?: Record<string, string>;
    tags?: Array<{ name: string; value: string }>;
  }

  interface SendEmailResponse {
    id: string;
  }

  interface ResendError {
    statusCode: number;
    message: string;
    name: string;
  }

  interface Emails {
    send(
      payload: SendEmailRequest,
    ): Promise<{ data: SendEmailResponse | null; error: ResendError | null }>;
  }

  export class Resend {
    readonly emails: Emails;
    constructor(apiKey?: string);
  }
}
