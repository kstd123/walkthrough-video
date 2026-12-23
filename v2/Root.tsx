import React from 'react';
import { Composition, registerRoot, staticFile } from 'remotion';
import { Film, type Props } from './Film.tsx';
const Scene = (props: Props) => (
  <Film {...props} media={staticFile('wv/index').replace(/index$/, '')} />
);
const Root = () => (
  <Composition
    id="Walkthrough"
    component={Scene}
    defaultProps={{} as Props}
    width={1920}
    height={1080}
    fps={30}
    durationInFrames={1}
    calculateMetadata={({ props }) => ({
      width: props.plan.width,
      height: props.plan.height,
      fps: props.plan.fps,
      durationInFrames: props.plan.frames.length,
    })}
  />
);
registerRoot(Root);
