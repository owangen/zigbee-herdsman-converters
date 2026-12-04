import {describe, expect, it} from "vitest";
import {findByDevice} from "../src/index";
import * as tuya from "../src/lib/tuya";
import type {Fz, Tuya} from "../src/lib/types";
import {mockDevice} from "./utils";

describe("Futurehome thermostat DP 105", () => {
    const manufacturer = "_TZE200_4hbx5cvx";
    const sample = Buffer.from("000000b4018600cd02f300d704fb00c8012c00b401e000be032a00d8052800cd000100b9007800c402d000d2059f00cb", "hex");
    // Captured from a real _TZE200_4hbx5cvx on 2026-12-04 at 17:52:20 Europe/Oslo.
    // A periodic DP 105 report, not a synthetic fixture or proof of weekday assignments.
    const hardwareReport = Buffer.from("016800c802b200c803de00c8047400e6016800be02b200c803de00c8047400e6016800be02b200c803de00c8047400e6", "hex");
    const hardwareSchedule = {
        schedule_group_1: "06:00/20 11:30/20 16:30/20 19:00/23",
        schedule_group_2: "06:00/19 11:30/20 16:30/20 19:00/23",
        schedule_group_3: "06:00/19 11:30/20 16:30/20 19:00/23",
    };
    let sequence = 0;
    async function report(data: Buffer, manufacturerName = manufacturer, datatype = 0, additionalDatapoints: Tuya.DpValue[] = []) {
        const device = mockDevice({modelID: "TS0601", manufacturerName, endpoints: [{ID: 1}]});
        const definition = await findByDevice(device);
        const msg = {
            data: {dpValues: [{dp: 105, datatype, data}, ...additionalDatapoints]},
            device,
            endpoint: device.endpoints[0],
            meta: {zclTransactionSequenceNumber: ++sequence},
        } as unknown as Fz.Message;
        return tuya.fz.datapoints.convert(definition, msg, null, {}, {device, state: {}, deviceExposesChanged: () => {}});
    }
    it("replays the captured hardware report", async () => {
        expect(hardwareReport).toHaveLength(48);
        expect(await report(hardwareReport)).toEqual(hardwareSchedule);
    });
    it("decodes the three groups in device order", async () => {
        expect(await report(sample)).toEqual({
            schedule_group_1: "00:00/18 06:30/20.5 12:35/21.5 21:15/20",
            schedule_group_2: "05:00/18 08:00/19 13:30/21.6 22:00/20.5",
            schedule_group_3: "00:01/18.5 02:00/19.6 12:00/21 23:59/20.3",
        });
    });
    it("ignores unverified variants and malformed schedules", async () => {
        for (const manufacturerName of ["_TZE204_e5hpkc6d", "_TZE200_e5hpkc6d"]) {
            expect(await report(sample, manufacturerName)).toEqual({});
        }
        for (const length of [0, 1, 16, 32, 47, 49]) {
            expect(await report(Buffer.alloc(length))).toEqual({});
        }
        const invalid = Buffer.from(sample);
        invalid.writeUInt16BE(1440, 44);
        expect(await report(invalid)).toEqual({});
    });
    it("ignores non-raw DP 105 values", async () => {
        expect(await report(Buffer.from([0, 0, 0, 1]), manufacturer, 2)).toEqual({});
        expect(await report(Buffer.from("invalid"), manufacturer, 3)).toEqual({});
    });
    it("keeps other thermostat datapoints when a schedule is valid or malformed", async () => {
        const datapoints = [
            {dp: 1, datatype: 1, data: Buffer.from([1])},
            {dp: 2, datatype: 4, data: Buffer.from([0])},
            {dp: 16, datatype: 2, data: Buffer.from([0, 0, 0, 24])},
            {dp: 24, datatype: 2, data: Buffer.from([0, 0, 0, 23])},
            {dp: 101, datatype: 2, data: Buffer.from([0, 0, 0, 22])},
            {dp: 104, datatype: 1, data: Buffer.from([1])},
        ];
        const expected = {
            system_mode: "heat",
            preset: "user",
            current_heating_setpoint: 24,
            local_temperature: 23,
            local_temperature_floor: 22,
            running_state: "heat",
        };
        expect(await report(hardwareReport, manufacturer, 0, datapoints)).toEqual({...hardwareSchedule, ...expected});
        expect(await report(hardwareReport.subarray(0, 47), manufacturer, 0, datapoints)).toEqual(expected);
    });
    it("exposes read-only schedules only for the verified fingerprint", async () => {
        for (const manufacturerName of [manufacturer, "_TZE204_e5hpkc6d", "_TZE200_e5hpkc6d"]) {
            const device = mockDevice({modelID: "TS0601", manufacturerName, endpoints: [{ID: 1}]});
            const definition = await findByDevice(device);
            const exposes = typeof definition.exposes === "function" ? definition.exposes(device, {}) : definition.exposes;
            const schedules = exposes.filter((expose) => expose.property?.startsWith("schedule_group_"));
            expect(schedules.map(({property, access}) => ({property, access}))).toEqual(
                manufacturerName === manufacturer ? Object.keys(hardwareSchedule).map((property) => ({property, access: 1})) : [],
            );
            const mapping = definition.meta.tuyaDatapoints.find(([dp]) => dp === 105);
            expect(mapping[2].to).toBeUndefined();
        }
    });
});
