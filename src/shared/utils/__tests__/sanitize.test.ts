import { sanitizeString } from "../sanitize";

describe("sanitizeString", () => {
  it("should trim leading and trailing whitespace", () => {
    expect(sanitizeString("  hello world  ")).toBe("hello world");
  });

  it("should strip HTML tags", () => {
    expect(sanitizeString("<p>hello <strong>world</strong></p>")).toBe("hello world");
  });

  it("should handle nested HTML tags", () => {
    expect(sanitizeString("<div><span>test</span></div>")).toBe("test");
  });

  it("should both trim and strip HTML tags", () => {
    expect(sanitizeString("   <h1>title</h1>   ")).toBe("title");
  });

  it("should return empty string if input contains only HTML tags", () => {
    expect(sanitizeString("<div></div>")).toBe("");
  });
});
