import { UIAbility } from '@kit.AbilityKit';
import { window } from '@kit.ArkUI';
import { BusinessError } from '@kit.BasicServicesKit';

export default class EntryAbility extends UIAbility {
  onWindowStageCreate(windowStage: window.WindowStage): void {
    // Keep interactive content in the system safe area. Only the background in Index expands.
    windowStage.loadContent('pages/Index', (error: BusinessError) => {
      if (error.code) console.error('NAVA interface could not load');
    });
  }
}
