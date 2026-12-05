import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";
import { RETRY } from "../src/config";

// The board's one retry after a failed read waits 2.5 s in the app (public RPCs rate-limit); tests do not wait.
RETRY.delayMs = 0;

afterEach(() => cleanup());
