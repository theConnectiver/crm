import { describe, expect, it } from "vitest";
import { QueryClientProvider, useQuery } from "@tanstack/react-query";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { createCrmQueryClient, shouldRetry } from "./queryRetry";

const httpError = (status: number) => Object.assign(new Error("x"), { status });

describe("shouldRetry", () => {
  it.each([400, 401, 403, 404, 422])("does not retry a %i", (status) => {
    expect(shouldRetry(0, httpError(status))).toBe(false);
  });

  it.each([408, 429, 500, 503])("retries a %i", (status) => {
    expect(shouldRetry(0, httpError(status))).toBe(true);
  });

  it("retries a network error without status", () => {
    expect(shouldRetry(0, new TypeError("Failed to fetch"))).toBe(true);
  });

  it("stops after two retries", () => {
    expect(shouldRetry(1, httpError(500))).toBe(true);
    expect(shouldRetry(2, httpError(500))).toBe(false);
  });
});

describe("createCrmQueryClient", () => {
  it("shows a 404 list error after a single request", async () => {
    // Arrange
    let calls = 0;
    const List = () => {
      const { error } = useQuery({
        queryKey: ["list"],
        queryFn: async () => {
          calls += 1;
          throw httpError(404);
        },
      });
      return error ? <p>list failed</p> : <p>loading</p>;
    };

    // Act
    await render(
      <QueryClientProvider client={createCrmQueryClient(false)}>
        <List />
      </QueryClientProvider>,
    );

    // Assert
    await expect.element(page.getByText("list failed")).toBeVisible();
    expect(calls).toBe(1);
  });
});
