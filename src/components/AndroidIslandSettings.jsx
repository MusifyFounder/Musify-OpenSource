import { useEffect, useRef, useState } from 'react';
import { App } from '@capacitor/app';
import { platformBridge, applyIslandGeometry } from '../platform/platformBridge';

const axes = [['x','Horizontal position',0,100],['y','Vertical position',0,100],['width','Width',75,150],['height','Height',75,150]];
export default function AndroidIslandSettings() {
  const [config,setConfig] = useState(null);
  const revision = useRef(0), pending = useRef(Promise.resolve());
  const [error,setError] = useState('');
  useEffect(() => {
    let active=true;
    const refresh=()=> {
      const request = revision.current;
      return pending.current.then(() => platformBridge.nativeAudio.getIsland()).then(value => {
        if (active && request === revision.current) { setConfig(value); applyIslandGeometry(value); }
      }).catch(e=>{if(active)setError(e.message);});
    };
    refresh();
    const listener=App.addListener('appStateChange',({isActive})=>{if(isActive)refresh();});
    return ()=>{active=false;void listener.then(handle=>handle.remove());};
  },[]);
  function change(values) {
    setError('');
    const request = ++revision.current;
    const preview = { ...config, ...values };
    setConfig(preview);
    applyIslandGeometry(preview);
    pending.current = pending.current.then(async () => {
      try {
        const result = await platformBridge.nativeAudio.setIsland(values);
        if (request === revision.current) { setConfig(result); applyIslandGeometry(result); }
      } catch (error) {
        if (request === revision.current) setError(error.message);
      }
    });
  }
  return <section className="space-y-3" aria-label="Floating notch">
    <h4 className="font-medium text-white">Floating notch</h4>
    {config && <>
      <label className="flex min-h-11 items-center justify-between gap-4">Show over other apps
        <input type="checkbox" checked={config.enabled} onChange={e=>change({enabled:e.target.checked})}/></label>
      {config.enabled && !config.allowed && <button className="min-h-11 text-sm underline" onClick={()=>change({enabled:true})}>Allow Musify to display over other apps</button>}
      {axes.map(([key,label,min,max])=><label key={key} className="grid grid-cols-[1fr_auto] items-center gap-x-3 text-sm">
        {label}<output className="tabular-nums">{Number(config[key].toFixed(1))}%</output>
        <input className="col-span-2 h-10 w-full" type="range" min={min} max={max} step={key === 'y' ? 0.1 : 1} value={config[key]}
          onChange={e=>change({[key]:Number(e.target.value)})}/></label>)}
      <div className="flex flex-wrap gap-x-4">
        <button type="button" className="min-h-11 text-sm underline" onClick={()=>change({y:0})}>Highest safe position</button>
        <button type="button" className="min-h-11 text-sm underline" onClick={()=>change({x:50,y:10,width:100,height:100})}>Reset position and size</button>
      </div>
    </>}
    {error && <p role="status">{error}</p>}
  </section>;
}
