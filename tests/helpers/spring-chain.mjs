// Offline spring chains for long strands that can snag on the head in Bullet.
// A chain is a list of PMX bones from the hairline to the last weighted tip.
// Simulate world-space particles and recover the local rotations afterwards.
import {Vector3, Quaternion} from "three";
import { physicsDt as dt, physicsSteps } from "./physics-timing.mjs";

export function springChain(bones) {
  const base = new Vector3(), q = new Quaternion();
  const links=bones.slice(1).map(b=>b.position.clone());
  links.push(links.at(-1).clone());
  const particles=links.map(v=>({
    point:new Vector3(),velocity:new Vector3(),target:new Vector3(),
    rest:v.clone(),length:v.length(),delta:new Vector3(),prior:new Vector3()
  }));
  let initialized=false;
  const goal=new Vector3(),world=new Quaternion(),carry=new Quaternion();
  const prevBase=new Vector3(),prevRotation=new Quaternion();
  return function update(origin,rotation,colliders){
    if(!initialized){
      prevBase.copy(origin);prevRotation.copy(rotation);
    }
    for(let step=1;step<=physicsSteps;step++){
      base.lerpVectors(prevBase,origin,step/physicsSteps);
      q.slerpQuaternions(prevRotation,rotation,step/physicsSteps);
      goal.copy(base);
      let previous=base;
      for(const [i,p] of particles.entries()){
        // Fall away from the head. Keep the authored outward spread and
        // let successively softer springs carry the turn down the strand.
        const gravity=Math.min(.63,.16+i*.075);
        const dir=p.target.copy(p.rest).applyQuaternion(q).multiplyScalar(1-gravity);
        dir.y-=gravity*p.length;
        goal.add(dir.setLength(p.length));
        if(!initialized)p.point.copy(goal);
        p.prior.copy(p.point);
        const frequency=30/(1+.29*i);
        p.velocity.addScaledVector(p.delta.subVectors(goal,p.point),dt*frequency**2)
          .multiplyScalar(Math.exp(-1.24*frequency*dt));
        p.point.addScaledVector(p.velocity,dt);
        for(const {center,radius} of colliders){
          const dist=p.delta.subVectors(p.point,center).length();
          if(dist<radius)p.point.copy(center).add(p.delta.setLength(radius));
        }
        p.delta.subVectors(p.point,previous).normalize();
        // Resist folds, particularly where the first link meets the head.
        p.delta.lerp(dir.normalize(),i===0?.56:.14).setLength(p.length);
        p.point.copy(previous).add(p.delta);
        p.velocity.subVectors(p.point,p.prior).divideScalar(dt).clampLength(0,35);
        previous=p.point;
      }
      initialized=true;
    }
    prevBase.copy(origin);prevRotation.copy(rotation);
    carry.copy(rotation);
    for(const [i,p] of particles.entries()){
      const bone=bones[i];
      world.setFromUnitVectors(goal.copy(p.rest).normalize().applyQuaternion(rotation),
        p.delta.normalize()).multiply(rotation);
      bone.quaternion.copy(carry).invert().multiply(world).normalize();
      carry.copy(world);
    }
  };
}
