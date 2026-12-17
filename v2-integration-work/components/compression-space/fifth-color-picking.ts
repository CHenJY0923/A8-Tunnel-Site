import type { ArchiveFrame } from './fifth-layout';

// Colour frames have parallel faces. Projecting their rectangles directly
// avoids allocating and sorting ray hits for every pointer event.
export function createColorFramePicker(frames: ArchiveFrame[]) {
  const channels = new Map<string, ArchiveFrame[]>();
  const slots = new Map<number, ArchiveFrame>();
  for (const frame of frames) {
    if (!frame.destination) continue;
    slots.set(frame.index, frame);
    const channel = channels.get(frame.channelId);
    if (channel) channel.push(frame);
    else channels.set(frame.channelId, [frame]);
  }
  for (const channel of channels.values()) channel.sort((a, b) => a.depthIndex - b.depthIndex);

  return {
    pick(x: number, y: number, cameraZ: number, focal: number, currentChannel?: string): number | null {
      let chosen: number | null = null;
      let nearestChannel = Infinity;
      for (const [name, channel] of channels) {
        const near = channel[0];
        const far = channel[channel.length - 1];
        const nearScale = focal / (cameraZ - near.position.z);
        const farScale = focal / (cameraZ - far.position.z);
        const vx = far.position.x * farScale - near.position.x * nearScale;
        const vy = far.position.y * farScale - near.position.y * nearScale;
        const length = Math.hypot(vx, vy) || 1;
        const ux = vx / length;
        const uy = vy / length;
        let nearestDepth = Infinity;
        let candidate: ArchiveFrame | undefined;
        for (const frame of channel) {
          const scale = focal / (cameraZ - frame.position.z);
          const dx = x - frame.position.x * scale;
          const dy = y - frame.position.y * scale;
          if (Math.abs(dx) > frame.width * scale / 2 + 2 || Math.abs(dy) > frame.height * scale / 2 + 2) continue;
          const along = Math.abs(dx * ux + dy * uy);
          if (along >= nearestDepth) continue;
          nearestDepth = along;
          candidate = frame;
        }
        if (!candidate) continue;
        const scale = focal / (cameraZ - candidate.position.z);
        const dx = x - candidate.position.x * scale;
        const dy = y - candidate.position.y * scale;
        const separation = Math.hypot(dx / (candidate.width * scale), dy / (candidate.height * scale));
        const score = separation - (name === currentChannel ? .055 : 0);
        if (score < nearestChannel) {
          chosen = candidate.index;
          nearestChannel = score;
        }
      }
      return chosen;
    },
    next(current: number | null, target: number) {
      const from = current === null ? undefined : slots.get(current);
      const to = slots.get(target);
      if (!from || !to || from.channelId !== to.channelId || from.depthIndex === to.depthIndex) return target;
      return channels.get(from.channelId)?.[from.depthIndex + Math.sign(to.depthIndex - from.depthIndex)]?.index ?? target;
    },
  };
}
