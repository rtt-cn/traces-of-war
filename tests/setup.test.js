"use strict"

// Run with: node --test

const { describe, test } = require("node:test")
const assert = require("node:assert/strict")

const rules = require("../rules.js")
const data = require("../data.js")

describe("setup", () => {
	test("Campaign scenario creates correct initial game state", () => {
		const state = rules.setup(1, "Campaign", {})

		assert.equal(state.turn, 1, "game starts on turn 1")
		assert.deepEqual(state.cps_controlled, [], "no crossing points controlled at start")
		assert.deepEqual(state.reduced, [], "no units start reduced")
		assert.deepEqual(state.eliminated, [], "no units start eliminated")
	})
})
