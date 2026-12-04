import {
  EmailTaken,
  Forbidden,
  InvalidClient,
  InvalidCredentials,
  InvalidProject,
  ProjectNotFound,
  Unauthenticated,
} from "@huygen/domain";
import type { ErrorHandler } from "hono";
import { HTTPException } from "hono/http-exception";
import type { ContentfulStatusCode } from "hono/utils/http-status";

const statusOf = new Map<new () => Error, ContentfulStatusCode>([
  [Unauthenticated, 401],
  [InvalidCredentials, 401],
  [Forbidden, 403],
  [EmailTaken, 422],
  [ProjectNotFound, 404],
  [InvalidClient, 422],
  [InvalidProject, 422],
]);

export const errorResponse: ErrorHandler = (error, c) => {
  if (error instanceof HTTPException) return error.getResponse();
  const status = statusOf.get(error.constructor as new () => Error);
  if (!status) throw error;
  return c.json({ error: error.message }, status);
};
