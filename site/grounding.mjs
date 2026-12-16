// A static inspection pose has no implied support contacts. Only deliberate
// grounded postures receive contact correction; locomotion and airborne
// clips retain their native vertical movement.
const groundMotions=new Set(['idle','quadidle','nativesleep']);
const groundPostures=new Set(['standing','resting','sleeping']);
export function shouldGroundPose({hasAction,motion,posture,transition}){
  if(!hasAction)return false;
  if(motion)return groundMotions.has(motion);
  return Boolean(transition)||groundPostures.has(posture);
}
export function groundCorrection(minY){
  return Number.isFinite(minY)?-minY:0;
}
