import type { NextFunction, Request, Response } from "express";
import { describeError } from "./errors.js";
import { getMember, type Member } from "../households/db.js";

const COOKIE = "member";
const ONE_YEAR = 365 * 24 * 60 * 60 * 1000;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export const isId = (value: unknown): value is string =>
  typeof value === "string" && UUID.test(value);

export function readId(value: unknown): string {
  if (!isId(value)) throw new Error("Not found");
  return value;
}

type AppRequest = Request<Record<string, string>>;

/** Sends the action's result as JSON, or explains what went wrong. */
export const reply =
  (action: (req: AppRequest, res: Response) => Promise<unknown>) =>
  async (req: AppRequest, res: Response) => {
    try {
      res.json((await action(req, res)) ?? {});
    } catch (error) {
      res.status(400).json({ error: describeError(error) });
    }
  };

export function readToken(req: Request): string | null {
  const cookies = req.headers.cookie?.split(/;\s*/) ?? [];
  return cookies.find((cookie) => cookie.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1) || null;
}

/** Makes this browser remember which member it belongs to. */
export function rememberMember(res: Response, token: string): void {
  res.cookie(COOKIE, token, { ...cookieOptions(), maxAge: ONE_YEAR });
}

export function forgetMember(res: Response): void {
  res.clearCookie(COOKIE, cookieOptions());
}

/** Deployed, the cookie is only sent over HTTPS. Locally, pages use plain HTTP. */
const cookieOptions = () =>
  ({ httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production" }) as const;

export async function findMember(req: Request): Promise<Member | null> {
  const token = readToken(req);
  return token ? getMember(token) : null;
}

/** Only lets members of a household through. See `memberOf`. */
export async function requireMember(req: Request, res: Response, next: NextFunction) {
  try {
    const member = await findMember(req);
    if (member) {
      res.locals.member = member;
      return next();
    }
    res.status(401).json({ error: "Create or join a household first" });
  } catch (error) {
    res.status(500).json({ error: describeError(error) });
  }
}

/** The member making this request, on routes that use `requireMember`. */
export const memberOf = (res: Response): Member => res.locals.member as Member;
