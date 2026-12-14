// Copyright (c) Microsoft Corporation.
// Licensed under the MIT License.

import { strict as assert } from "assert";
import { getBootedSimulatorId } from "../script/commands/debug";

// Shape of `xcrun simctl list devices --json`: devices are grouped in an object keyed by runtime id
function simctlList(devicesByRuntime: Record<string, Array<{ udid: string; state: string }>>) {
  return { devices: devicesByRuntime };
}

describe("debug ios: getBootedSimulatorId", () => {
  it("returns the udid of the booted simulator across runtimes", () => {
    const list = simctlList({
      "com.apple.CoreSimulator.SimRuntime.iOS-17-5": [{ udid: "AAAA", state: "Shutdown" }],
      "com.apple.CoreSimulator.SimRuntime.iOS-18-1": [
        { udid: "BBBB", state: "Shutdown" },
        { udid: "CCCC", state: "Booted" },
      ],
    });

    assert.equal(getBootedSimulatorId(list), "CCCC");
  });

  it("returns undefined when no simulator is booted", () => {
    const list = simctlList({ "com.apple.CoreSimulator.SimRuntime.iOS-18-1": [{ udid: "AAAA", state: "Shutdown" }] });

    assert.equal(getBootedSimulatorId(list), undefined);
  });

  it("returns undefined when no runtimes are installed", () => {
    assert.equal(getBootedSimulatorId(simctlList({})), undefined);
  });
});
