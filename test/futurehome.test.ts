import {describe, expect, it} from "vitest";
import {findByDevice} from "../src/index";
import * as tuya from "../src/lib/tuya";
import type {Fz} from "../src/lib/types";
import {mockDevice} from "./utils";

describe("Futurehome thermostat DP 105", () => {
    const manufacturer = "_TZE200_4hbx5cvx";
    const sample = Buffer.from("000000b4018600cd02f300d704fb00c8012c00b401e000be032a00d8052800cd000100b9007800c402d000d2059f00cb", "hex");
    let sequence = 0;
    async function report(data: Buffer, manufacturerName = manufacturer) {
        const device = mockDevice({modelID: "TS0601", manufacturerName, endpoints: [{ID: 1}]});
        const definition = await findByDevice(device);
        const msg = {
            data: {dpValues: [{dp: 105, datatype: 0, data}]},
            device,
            endpoint: device.endpoints[0],
            meta: {zclTransactionSequenceNumber: ++sequence},
        } as unknown as Fz.Message;
        return tuya.fz.datapoints.convert(definition, msg, null, {}, {device, state: {}, deviceExposesChanged: () => {}});
    }
    it("decodes the three groups in device order", async () => {
        expect(await report(sample)).toEqual({
            schedule_group_1: "00:00/18 06:30/20.5 12:35/21.5 21:15/20",
            schedule_group_2: "05:00/18 08:00/19 13:30/21.6 22:00/20.5",
            schedule_group_3: "00:01/18.5 02:00/19.6 12:00/21 23:59/20.3",
        });
    });
    it("ignores unverified variants and malformed schedules", async () => {
        expect(await report(sample, "_TZE204_e5hpkc6d")).toEqual({});
        expect(await report(sample.subarray(0, 47))).toEqual({});
        const invalid = Buffer.from(sample);
        invalid.writeUInt16BE(1440, 44);
        expect(await report(invalid)).toEqual({});
    });
});
