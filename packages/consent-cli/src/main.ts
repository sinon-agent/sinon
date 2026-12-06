#!/usr/bin/env node
import { nodeIo, run } from "./cli.ts";

process.exitCode = await run(process.argv.slice(2), nodeIo());
