import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { applyPolicy } from "../../auth/policy.ts";
import type { Db } from "../../db/open.ts";
import { stalwartAs } from "../../stalwart/admin/index.ts";
import { actorOf, errors, viaStalwart } from "../routes/mailboxes.ts";
import { resolvePeople } from "./people.ts";

const address = z.string().trim().max(254).email();
const messageId = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, "Invalid id");

const recipient = z.object({
  name: z.string().nullable(),
  email: z.string(),
  role: z.enum(["from", "to", "cc"]),
});

const answer = z.object({
  contact: z
    .object({
      id: z.number(),
      firstName: z.string().nullable(),
      lastName: z.string().nullable(),
      title: z.string().nullable(),
    })
    .optional(),
  company: z.object({ id: z.number(), name: z.string() }).optional(),
  deals: z
    .array(
      z.object({
        id: z.number(),
        name: z.string(),
        stage: z.string(),
        amount: z.number().nullable(),
      }),
    )
    .optional(),
  tasks: z
    .array(
      z.object({
        id: z.number(),
        text: z.string().nullable(),
        type: z.string().nullable(),
        dueDate: z.string().nullable(),
      }),
    )
    .optional(),
  exchanges: z
    .array(
      z.object({
        messageId: z.string(),
        subject: z.string(),
        date: z.string().nullable(),
        direction: z.enum(["received", "sent"]),
      }),
    )
    .optional(),
  threadRecipients: z.array(recipient).optional(),
  nextAppointment: z
    .object({
      id: z.string(),
      title: z.string(),
      start: z.string(),
      timeZone: z.string().nullable(),
    })
    .optional(),
});

/** CRM context of an address for the signed-in user (session only: mail and calendar are theirs). */
export async function peopleRoutes(
  app: FastifyInstance,
  { db }: { db: Db },
): Promise<void> {
  applyPolicy(app, "session-or-oauth");
  app.withTypeProvider<ZodTypeProvider>().get(
    "/api/people",
    {
      schema: {
        tags: ["mail"],
        summary:
          "Contact, company, open deals and tasks, last 5 exchanges (no body), thread recipients and next appointment for an address; {} when unknown",
        querystring: z.object({
          address,
          messageId: messageId.optional(),
        }),
        response: { 200: answer, ...errors },
      },
    },
    async (request) => {
      const actor = actorOf(request);
      return viaStalwart(() =>
        resolvePeople(db, stalwartAs(actor), actor.subject, request.query),
      );
    },
  );
}
