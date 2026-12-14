// Copyright (c) Microsoft Corporation.
// Licensed under the MIT License.

import * as childProcess from "child_process";
import * as cli from "../../script/types/cli";

const simctl = require("simctl");
const which = require("which");

interface IDebugPlatform {
  getLogProcess(): any;
  normalizeLogMessage(message: string): string;
}

class AndroidDebugPlatform implements IDebugPlatform {
  public getLogProcess(): any {
    try {
      which.sync("adb");
    } catch {
      throw new Error("ADB command not found. Please ensure it is installed and available on your path.");
    }

    const numberOfAvailableDevices = this.getNumberOfAvailableDevices();
    if (numberOfAvailableDevices === 0) {
      throw new Error("No Android devices found. Re-run this command after starting one.");
    }

    // For now there is no ability to specify device for debug like:
    // code-push debug android "192.168.121.102:5555"
    // So we have to throw an error in case more than 1 android device was attached
    // otherwise we will very likely run into an exception while trying to read ‘adb logcat’ from device which codepushified app is not running on.
    if (numberOfAvailableDevices > 1) {
      throw new Error(`Found "${numberOfAvailableDevices}" android devices. Please leave only one device you need to debug.`);
    }

    return childProcess.spawn("adb", ["logcat"]);
  }

  // The following is an example of what the output looks
  // like when running the "adb devices" command.
  //
  // List of devices attached
  // emulator-5554    device
  // 192.168.121.102:5555    device
  private getNumberOfAvailableDevices(): number {
    const output = childProcess.execSync("adb devices").toString();
    const matches = output.match(/\b(device)\b/gim);
    if (matches !== null) {
      return matches.length;
    }
    return 0;
  }

  public normalizeLogMessage(message: string): string {
    // Check to see whether the message includes the source URL
    // suffix, and if so, strip it. This can occur in Android Cordova apps.
    const sourceURLIndex: number = message.indexOf('", source: file:///');
    if (~sourceURLIndex) {
      return message.substring(0, sourceURLIndex);
    } else {
      return message;
    }
  }
}

// `xcrun simctl list devices --json` groups devices in an object keyed by runtime id
export function getBootedSimulatorId(simctlList: any): string | undefined {
  const devices: any[] = Object.values(simctlList.devices ?? {}).flat();
  return devices.find((device: any) => device.state === "Booted")?.udid;
}

class iOSDebugPlatform implements IDebugPlatform {
  public getLogProcess(): any {
    if (process.platform !== "darwin") {
      throw new Error("iOS debug logs can only be viewed on OS X.");
    }

    const output: any = simctl.list({ devices: true, silent: true });
    if (!output.json) {
      throw new Error("Could not list iOS simulators. Check that Xcode and its command line tools are installed.");
    }

    const simulatorID = getBootedSimulatorId(output.json);
    if (!simulatorID) {
      throw new Error("No iOS simulators found. Re-run this command after starting one.");
    }

    // Simulators no longer write a system.log: read the unified log instead
    return childProcess.spawn("xcrun", [
      "simctl",
      "spawn",
      simulatorID,
      "log",
      "stream",
      "--style",
      "compact",
      "--level",
      "debug",
      "--predicate",
      `eventMessage CONTAINS "${logMessagePrefix.trim()}"`,
    ]);
  }

  public normalizeLogMessage(message: string): string {
    return message;
  }
}

const logMessagePrefix = "[CodePush] ";
function processLogData(logData: Buffer) {
  const content = logData.toString();
  content
    .split("\n")
    .filter((line: string) => line.indexOf(logMessagePrefix) > -1)
    .map((line: string) => {
      // Allow the current platform
      // to normalize the message first.
      line = this.normalizeLogMessage(line);

      // Strip the CodePush-specific, platform agnostic
      // log message prefix that is added to each entry.
      const message = line.substring(line.indexOf(logMessagePrefix) + logMessagePrefix.length);

      const timeStamp = new Date().toLocaleTimeString("en-US", { hourCycle: "h23" });
      return `[${timeStamp}] ${message}`;
    })
    .forEach((line: string) => console.log(line));
}

const debugPlatforms: any = {
  android: new AndroidDebugPlatform(),
  ios: new iOSDebugPlatform(),
};

export default function (command: cli.IDebugCommand): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const platform: string = command.platform.toLowerCase();
    const debugPlatform: IDebugPlatform = debugPlatforms[platform];

    if (!debugPlatform) {
      const availablePlatforms = Object.getOwnPropertyNames(debugPlatforms);
      return reject(new Error(`"${platform}" is an unsupported platform. Available options are ${availablePlatforms.join(", ")}.`));
    }

    try {
      const logProcess = debugPlatform.getLogProcess();
      console.log(`Listening for ${platform} debug logs (Press CTRL+C to exit)`);

      logProcess.stdout.on("data", processLogData.bind(debugPlatform));

      // Log tools print warnings on stderr while they keep running (`log stream` does at startup),
      // so only treat stderr as the failure reason when the process exits with an error
      let stderr = "";
      logProcess.stderr.on("data", (data: Buffer) => (stderr += data.toString()));
      logProcess.on("error", reject);
      logProcess.on("close", (code: number | null) => {
        if (code) {
          reject(new Error(stderr.trim() || `The ${platform} log process exited with code ${code}.`));
        } else {
          resolve();
        }
      });
    } catch (e) {
      reject(e);
    }
  });
}
