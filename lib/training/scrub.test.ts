import { expect, it } from "vitest";
import { scrubber } from "./scrub";
import { TRAINING_VERSION, trainingStatus } from "./consent";

const { text, deep } = scrubber({ me: ["Rahul Sharma", "raj_k"], them: ["Priya Sharma", "प्रिया", "motu"], others: ["Ann", null] });

it("replaces names: whole, in part, drawn out, any case, any script", () => {
  expect(text("Rahul Sharma and PRIYA sharma")).toBe("[ME] and [THEM]");
  expect(text("priyaaa! Priya's here, raj_k")).toBe("[THEM]! [THEM]'s here, [ME]");
  expect(text("प्रिया कहाँ हो motuuu")).toBe("[THEM] कहाँ हो [THEM]");
  expect(text("Ann called")).toBe("[PERSON_1] called");
});

it("leaves longer words that contain a name alone", () => {
  expect(text("Annual plan, priyanka, motupatlu, an apple")).toBe("Annual plan, priyanka, motupatlu, an apple");
  expect(scrubber({ me: ["You"], them: ["My Priya"] }).text("you and my Priya, my priya")).toBe("you and [THEM], [THEM]");
});

it("replaces contact details, links, dates and long numbers, not small ones", () => {
  expect(text("a.b@x.com rahul@okaxis @some.one")).toBe("[EMAIL] [EMAIL] [HANDLE]");
  expect(text("+91 98765-43210, (080) 2345 6789, ९८७६५४३२१०")).toBe("[NUMBER], [NUMBER], [NUMBER]");
  expect(text("https://x.co/abc?u=1 wa.me/919876 site.com")).toBe("[LINK] [LINK] [LINK]");
  expect(text("on 2024-03-12 at 10:30, 5 times, 2024")).toBe("on [DATE] at 10:30, 5 times, 2024");
});

it("reaches into nested JSON and works with no names", () => {
  expect(deep({ a: ["Priya", 2, null], b: { c: "me@x.in" } })).toEqual({ a: ["[THEM]", 2, null], b: { c: "[EMAIL]" } });
  expect(scrubber({ me: [], them: [] }).text("hi there")).toBe("hi there");
});

it("is off until a yes to the current version", () => {
  const at = new Date();
  expect(trainingStatus(null)).toEqual({ answered: false, on: false });
  expect(trainingStatus({ trainingConsentAt: null, trainingAnsweredAt: at, trainingVersion: TRAINING_VERSION })).toEqual({ answered: true, on: false });
  expect(trainingStatus({ trainingConsentAt: at, trainingAnsweredAt: at, trainingVersion: TRAINING_VERSION })).toEqual({ answered: true, on: true });
  expect(trainingStatus({ trainingConsentAt: at, trainingAnsweredAt: at, trainingVersion: TRAINING_VERSION - 1 })).toEqual({ answered: false, on: false });
});
