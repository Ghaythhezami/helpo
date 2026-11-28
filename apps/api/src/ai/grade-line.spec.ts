import { gradeLine } from "./prompts";

describe("gradeLine: the resources follow the grade the teacher asked for", () => {
  const bp = (gradeLevel: string) => ({ gradeLevel }) as never;
  it("uses the class grade when the topic states none or the same one", () => {
    expect(gradeLine({ grade: 11, blueprint: null })).toBe("Class grade: 11");
    expect(gradeLine({ grade: 11, blueprint: bp("Grade 11") })).toBe("Class grade: 11");
    expect(gradeLine({ grade: 6, blueprint: bp("Middle school") })).toBe("Class grade: 6");
  });
  it("a grade-8 topic in a grade-11 class is written for grade 8", () => {
    expect(gradeLine({ grade: 11, blueprint: bp("Grade 8") })).toBe("Lesson grade: Grade 8 (the teacher's topic asks for it; the class is grade 11). Write for the lesson grade.");
  });
});
