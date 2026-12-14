import {describe,expect,it} from 'vitest';
import {browserDemo} from '../demo';
import {gifFrameIndex,sceneAt,transitionDuration} from './scene';

describe('timeline-driven preview',()=>{
  it('blends outgoing and incoming source intervals at the actual cut',()=>{
    const plan=browserDemo().plan!;
    const duration=transitionDuration(plan.timeline[0],plan.timeline[1],24);
    const scene=sceneAt(plan,2+duration/2);
    expect(scene.current.index).toBe(1);
    expect(scene.previous?.index).toBe(0);
    expect(scene.progress).toBeCloseTo(.5);
    expect(scene.transition).toBe('fade');
    expect(sceneAt(plan,2+duration+.01).previous).toBeUndefined();
  });
  it('matches frame-quantized renderer duration caps and cut transitions',()=>{
    const plan=browserDemo().plan!;
    const first={...plan.timeline[0],duration:.25,transition:{name:'wipeleft' as const,duration:2}};
    expect(transitionDuration(first,plan.timeline[1],24)).toBe(.125);
    expect(transitionDuration({...first,transition:{name:'cut',duration:2}},plan.timeline[1],24)).toBe(0);
  });
  it('selects GIF frames solely by timeline time and respects non-uniform delays',()=>{
    const ends=[.08,.24,.28,.4];
    expect(gifFrameIndex(ends,.01)).toBe(0);
    expect(gifFrameIndex(ends,.08)).toBe(1);
    expect(gifFrameIndex(ends,.27)).toBe(2);
    expect(gifFrameIndex(ends,.4)).toBe(0);
    expect(gifFrameIndex(ends,.48)).toBe(1);
    for(let i=0;i<100;i++)expect(gifFrameIndex(ends,.15)).toBe(1);
  });
  it('keeps the last frame when scrubbing to or beyond the end',()=>{
    const plan=browserDemo().plan!;
    expect(sceneAt(plan,100).current.index).toBe(5);
    expect(sceneAt(plan,100).at).toBeCloseTo(12-1/24);
  });
});
