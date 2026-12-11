import assert from "node:assert/strict";
import test from "node:test";
import { ToolHubClient, ToolHubError } from "./toolhubClient";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);

function pngResponse(png = PNG_BYTES, status = 200, contentType = "image/png"): Response {
  return new Response(png, {
    status,
    headers: { "Content-Type": contentType }
  });
}

test("searchCourses normalizes item.row and URL-encodes Vietnamese queries", async () => {
  const requestedUrls: string[] = [];
  const client = new ToolHubClient({
    baseUrl: "https://toolhub.example",
    fetch: async (input) => {
      requestedUrls.push(String(input));
      return jsonResponse([
        {
          row: {
            "Mã học phần": "IT3030",
            "Tên học phần": "Kiến trúc máy tính",
            "Số tín chỉ": 3,
            "Học phần điều kiện": "IT3010",
            "Tên tiếng anh": "Computer Architecture"
          }
        }
      ]);
    }
  });

  const courses = await client.searchCourses("  Kiến trúc máy tính  ");

  assert.equal(new URL(requestedUrls[0]).searchParams.get("search"), "Kiến trúc máy tính");
  assert.deepEqual(courses, [
    {
      courseCode: "IT3030",
      name: "Kiến trúc máy tính",
      credits: "3",
      tuitionCredits: null,
      duration: null,
      managingFaculty: null,
      prerequisites: "IT3010",
      objectives: null,
      content: null,
      englishName: "Computer Architecture"
    }
  ]);
});

test("searchCourses returns an empty list when ToolHub finds no courses", async () => {
  const client = new ToolHubClient({
    fetch: async () => jsonResponse([])
  });

  assert.deepEqual(await client.searchCourses("không tồn tại"), []);
});

test("searchCourses retries a transient ToolHub error once", async () => {
  let calls = 0;
  const client = new ToolHubClient({
    retryCount: 1,
    sleep: async () => undefined,
    fetch: async () => {
      calls += 1;
      return calls === 1
        ? jsonResponse({ error: "temporary" }, 503)
        : jsonResponse([{ row: { "Mã học phần": "IT3030", "Tên học phần": "Kiến trúc" } }]);
    }
  });

  const courses = await client.searchCourses("IT3030");
  assert.equal(calls, 2);
  assert.equal(courses[0].courseCode, "IT3030");
});

test("searchCourses does not retry a permanent ToolHub HTTP error", async () => {
  let calls = 0;
  const client = new ToolHubClient({
    retryCount: 1,
    sleep: async () => undefined,
    fetch: async () => {
      calls += 1;
      return jsonResponse({ error: "bad request" }, 400);
    }
  });

  await assert.rejects(client.searchCourses("IT3030"), (error: unknown) =>
    error instanceof ToolHubError &&
    error.code === "TOOLHUB_REQUEST_FAILED" &&
    error.status === 400
  );
  assert.equal(calls, 1);
});

test("searchCourses converts an aborted request into a timeout error", async () => {
  const client = new ToolHubClient({
    timeoutMs: 10,
    retryCount: 0,
    fetch: async (_input, init) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          const error = new Error("aborted");
          error.name = "AbortError";
          reject(error);
        });
      })
  });

  await assert.rejects(client.searchCourses("IT3030"), (error: unknown) =>
    error instanceof ToolHubError && error.code === "TOOLHUB_TIMEOUT"
  );
});

test("searchCourses rejects malformed ToolHub data without inventing a course", async () => {
  const client = new ToolHubClient({
    fetch: async () => jsonResponse({ row: { "Mã học phần": "IT3030" } })
  });

  await assert.rejects(client.searchCourses("IT3030"), (error: unknown) =>
    error instanceof ToolHubError && error.code === "TOOLHUB_INVALID_RESPONSE"
  );
});

test("searchCourses validates the query before making a request", async () => {
  const client = new ToolHubClient({
    fetch: async () => {
      throw new Error("fetch must not be called");
    }
  });

  await assert.rejects(client.searchCourses("  "), (error: unknown) =>
    error instanceof ToolHubError && error.code === "INVALID_COURSE_QUERY"
  );
});

test("getCourseDependencyTree validates ToolHub PNG before returning a direct link", async () => {
  const requestedUrls: string[] = [];
  const client = new ToolHubClient({
    baseUrl: "https://toolhub.example",
    fetch: async (input, init) => {
      requestedUrls.push(String(input));
      assert.equal(init?.method, "GET");
      assert.equal(new Headers(init?.headers).get("Accept"), "image/png");
      return pngResponse();
    }
  });

  const tree = await client.getCourseDependencyTree("it3030");

  assert.equal(tree.courseCode, "IT3030");
  assert.equal(tree.url, "https://toolhub.example/hust/hocphan/IT3030?type=png");
  assert.equal(requestedUrls[0], tree.url);
});

test("accepts a digit-leading course code when requesting a dependency tree", async () => {
  const client = new ToolHubClient({
    baseUrl: "https://toolhub.example",
    fetch: async () => pngResponse()
  });

  const tree = await client.getCourseDependencyTree("1dl242");
  assert.equal(tree.courseCode, "1DL242");
  assert.equal(tree.url, "https://toolhub.example/hust/hocphan/1DL242?type=png");
});

test("getCourseGroupDependencyTree posts a plain-text course list and returns PNG", async () => {
  const client = new ToolHubClient({
    baseUrl: "https://toolhub.example",
    fetch: async (input, init) => {
      assert.equal(String(input), "https://toolhub.example/hust/nhomhocphan?type=png");
      assert.equal(init?.method, "POST");
      assert.equal(new Headers(init?.headers).get("Accept"), "image/png");
      assert.equal(new Headers(init?.headers).get("Content-Type"), "text/plain; charset=utf-8");
      assert.equal(init?.body, "IT3030,IT4735");
      return pngResponse();
    }
  });

  const tree = await client.getCourseGroupDependencyTree(["it3030", "IT4735", "IT3030"]);

  assert.deepEqual(tree.courseCodes, ["IT3030", "IT4735"]);
  assert.deepEqual(tree.png, PNG_BYTES);
});

test("getCourseDependencyTree rejects a response that is not a PNG", async () => {
  const client = new ToolHubClient({
    fetch: async () => pngResponse(PNG_BYTES, 200, "image/svg+xml")
  });

  await assert.rejects(client.getCourseDependencyTree("IT3030"), (error: unknown) =>
    error instanceof ToolHubError && error.code === "TOOLHUB_INVALID_RESPONSE"
  );
});

test("getCourseDependencyTree surfaces a 404 without retrying", async () => {
  let calls = 0;
  const client = new ToolHubClient({
    retryCount: 1,
    sleep: async () => undefined,
    fetch: async () => {
      calls += 1;
      return pngResponse(PNG_BYTES, 404);
    }
  });

  await assert.rejects(client.getCourseDependencyTree("IT3030"), (error: unknown) =>
    error instanceof ToolHubError &&
    error.code === "TOOLHUB_REQUEST_FAILED" &&
    error.status === 404
  );
  assert.equal(calls, 1);
});
