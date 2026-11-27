/* The shared scene owns presentation. The journal retains the real save,
 * Continue gate and review navigation; no reward is awarded from an animation. */
window.NavaGardenCelebration = class {
    constructor() {
        this.active=false;
        this.primary=document.getElementById('primary');
        this.label=document.getElementById('primary-label');
        this.marker=document.createComment('journal-primary');this.primary.before(this.marker);
        this.stage=document.querySelector('.stage');
        this.scene=new window.NavaCompletionScene(this.stage,this.primary);
    }
    prepare(record) {
        const id=window.NavaCompletionScenes.choose(record);
        if(this.preparedScene===id)return this.prepared;
        this.preparedScene=id;
        this.prepared=window.NavaCompletionScenes.preload(id);
        // Warm-up may fail while offline. Keep that failure handled until the
        // acknowledged save chooses whether to use this optional scene.
        this.prepared.catch(()=>{if(this.preparedScene===id)this.preparedScene=null;});
        return this.prepared;
    }
    update(scene,_time,record) {
        const active=scene==='celebrate';
        if(active!==this.active){
            this.active=active;
            if(active){
                const id=window.NavaCompletionScenes.choose(record);
                const ready=this.preparedScene===id?this.prepared:window.NavaCompletionScenes.preload(id);
                Promise.resolve(ready).then(async()=>{
                    if(!this.active)return;
                    await this.scene.show({scene:id,locale:__fluffyModules['entry-i18n.js'].language()});
                    if(!this.active)return;
                    this.stage.classList.add('has-garden-celebration');
                    this.stage.scrollTop=0;
                }).catch(()=>document.dispatchEvent(new Event('nava-completion-unavailable')));
            }else{
                this.stage.classList.remove('has-garden-celebration');
                this.marker.after(this.primary);this.primary.classList.remove('scene-continue');
                this.primary.removeAttribute('aria-label');this.scene.hide();
            }
        }
        if(active){const label=__fluffyModules['entry-i18n.js'].t('完成');if(this.label.textContent!==label)this.label.textContent=label;}
    }
};
