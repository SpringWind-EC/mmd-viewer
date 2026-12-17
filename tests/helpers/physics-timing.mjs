// Both secondary solvers advance on the same clock. The motion and video
// retain the source VMD's 30 Hz sampling regardless of solver precision.
export const motionFps = 30;
export const physicsHz = 180;
export const physicsSteps = physicsHz / motionFps;
export const physicsDt = 1 / physicsHz;
// Keep the original 180 Hz render and the earlier trials reproducible in place.
export const qieqieOutput = "stable";
