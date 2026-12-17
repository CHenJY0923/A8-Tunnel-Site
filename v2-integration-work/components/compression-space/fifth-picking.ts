import * as THREE from 'three';

export type PickFrame={index:number;channelId:string;depthIndex:number;width:number;height:number;
  position:THREE.Vector3;quaternion:THREE.Quaternion;destination:{entry:{id:string}}|null};

// These meshes are never added to the rendered scene. Raycasting uses ONLY
// this collection, so visual materials, opacity and overlay order cannot alter
// archive identity or make a filled photograph disappear from the hit layer.
export function createFramePicker(frames:PickFrame[]){
  const geometry=new THREE.PlaneGeometry(1,1);
  const material=new THREE.MeshBasicMaterial({side:THREE.DoubleSide,visible:false,depthWrite:false,colorWrite:false});
  const scale=new THREE.Vector3();
  const planes=frames.map(frame=>{
    const mesh=new THREE.Mesh(geometry,material);mesh.matrixAutoUpdate=false;
    mesh.matrix.compose(frame.position,frame.quaternion,scale.set(frame.width,frame.height,1));
    mesh.matrixWorld.copy(mesh.matrix);
    mesh.userData={frameIndex:frame.index,tunnelId:frame.channelId,localDepth:frame.depthIndex,
      archiveId:frame.destination?.entry.id??''};return mesh;
  });
  const enabled:THREE.Mesh[]=[];
  const hits:THREE.Intersection[]=[];
  return {planes,
    update(frames:PickFrame[]){
      enabled.length=0;
      for(const mesh of planes){const frame=frames[mesh.userData.frameIndex];
        if(!frame.destination)continue;
        enabled.push(mesh);
        mesh.userData.archiveId=frame.destination?.entry.id??'';
        mesh.userData.tunnelId=frame.channelId;mesh.userData.localDepth=frame.depthIndex;
        mesh.matrix.compose(frame.position,frame.quaternion,scale.set(frame.width,frame.height,1));mesh.matrixWorld.copy(mesh.matrix);
      }
    },
    pick(ray:THREE.Raycaster,current:number|null,edgeIntent?:(index:number)=>boolean):number|null{
      hits.length=0;ray.intersectObjects(enabled,false,hits);
      // A selected archive owns its ENTIRE rectangle, including its centre.
      // Never switch to geometry behind it while the pointer remains inside.
      if(current!==null&&hits.some(hit=>hit.object.userData.frameIndex===current))return current;
      // A clearly visible edge outside the current photo expresses intent to
      // browse that frame. Otherwise the nearest full plane always wins.
      const deliberate=edgeIntent?hits.find(hit=>edgeIntent(hit.object.userData.frameIndex)):undefined;
      return (deliberate??hits[0])?.object.userData.frameIndex??null;
    },
    dispose(){geometry.dispose();material.dispose();}
  };
}
