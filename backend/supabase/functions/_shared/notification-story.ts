/** Versioned, send-time editorial copy. Images are category artwork, never a
 * claimed photograph of the user's meal, face or surroundings. */
export type NotificationCategory = 'sleep' | 'nutrition' | 'exercise' | 'mood' | 'focus' | 'face' | 'weekly' | 'system';
export type NotificationStory = { version: 1; locale: 'zh' | 'en'; imageCategory: NotificationCategory; paragraphs: string[] };
type Copy = [string[], string[]];
const copy: Record<string, Copy> = {
  sleep: [[
    '忙了一天，先给自己留一小段慢下来的时间吧。把灯光调柔和，放下手边还没做完的事，挑两页轻松的书读一读。今天不用把每件事都做到完美。',
    '等有了困意，再安心上床。明早想起来时，可以记下大约几点睡、几点醒，以及醒来后的感受。纳瓦咪会陪你慢慢看见自己的作息变化。',
  ], [
    'After a busy day, make a little room to slow down. Soften the lights, put unfinished tasks aside and read a couple of easy pages. Everything does not have to be finished tonight.',
    'Head to bed when you feel sleepy. Tomorrow, note roughly when you slept and woke, and how you felt. Nava will help you notice your own patterns over time.',
  ]],
  nutrition: [[
    '下一餐可以从自己喜欢、吃着舒服的食物开始。给常吃的饭菜换一种搭配，或者加一点颜色，都是很轻松的尝试；不用因为上一餐吃得丰盛，就急着少吃或跳过一餐。',
    '有空时拍下这一餐，或者写两三个菜名就好。分量记个大概也没关系，之后还可以补充。纳瓦咪关心的是你的日常感受，不是一张必须满分的饮食答卷。',
  ], [
    'Start your next meal with foods you enjoy and feel comfortable eating. Try a different pairing or a little more colour. A generous previous meal does not mean you need to skip the next one.',
    'When convenient, take a picture or jot down a few dish names. A rough portion is fine and you can add details later. This is a record of your everyday life, not a test to pass.',
  ]],
  exercise: [[
    '活动不一定要安排成一场正式训练。身体舒服、有空的时候，绕熟悉的小路走一走，或者在桌边起身舒展一下，也可以是今天的小小停顿。',
    '如果还在恢复，就先把休息放在前面。记录做了什么、持续多久，以及结束后的感觉，比勉强追上某个数字更有帮助。纳瓦咪会按你留下的记录陪你回顾。',
  ], [
    'Movement does not always need to be a workout. If you feel well and have time, take a familiar short walk or stand up for a gentle stretch beside your desk.',
    'If you are still recovering, make room for rest first. Note what you did, for how long and how you felt afterwards, without chasing a number.',
  ]],
  mood: [[
    '现在的心情，可以慢慢讲。开心、烦闷、疲惫，或者一时说不清，都值得被好好听见。不用为了记录，把自己整理成某一种“应该有”的状态。',
    '可以从一句很小的话开始：刚才发生了什么，身体有什么感觉，或者此刻最想做什么。愿意的话，再写下一个能让自己舒服一点的小安排。纳瓦咪在这里陪着你。',
  ], [
    'Take your time with how you feel. Happy, frustrated, tired or hard to describe — there is room for all of it. You do not need to feel a certain way to make a record.',
    'Start with one small sentence: what happened, how your body feels, or what you would like right now. If you want, add one gentle thing you could do for yourself. Nava is here with you.',
  ]],
  focus: [[
    '先把眼前的事情拆成一个很小的开始吧：打开资料、写下第一句，或者把要用的东西放在一起。开始得小一点，也一样是在往前走。',
    '为这一小段留出专注时间，结束后起身看看远处，再决定下一步。计划花多久和实际做了多久可以不同，记录真实经过就好，没完成的部分也可以留给下次。',
  ], [
    'Make the first step small: open your notes, write the first sentence or gather what you need. A small beginning still counts as moving forward.',
    'Give that step a short focus block, then pause and look away from the screen before choosing what comes next. Log the time you actually spent; the rest can wait for another session.',
  ]],
  face: [[
    '想留下今天的面部状态时，可以找一处光线柔和的位置，让镜头和脸保持舒适的距离。不用修饰成“更好”的样子，这只是留给自己的日常记录。',
    '尽量使用相近的光线和拍摄方式，回顾时会更容易比较。照片只用来观察外观变化，不能据此判断健康或疾病；今天不想拍，也完全可以跳过。',
  ], [
    'If you would like to record your face today, find soft light and a comfortable distance from the camera. There is no need to make yourself look “better”; this is simply your own everyday record.',
    'Similar lighting and capture conditions make later comparisons easier. Photos describe visible appearance, not health or disease. It is fine to skip a photo today.',
  ]],
  weekly: [[
    '把这一周轻轻翻一遍吧。哪一天睡醒更舒服，哪一餐让你很满足，哪一小段专注最顺畅，都可以成为值得留下的发现。',
    '报告只会参考已经保存的记录，空白的日子不代表你做得不好。挑一个想继续保持的小习惯就够了，剩下的，我们下周再慢慢看。',
  ], [
    'Take a gentle look back at the week. A more restful morning, a satisfying meal or a good focus session can all be worth noticing.',
    'Your report uses saved records; a blank day is not a bad day. Choose one small habit you would like to keep, and we can revisit the rest next week.',
  ]],
  system: [[
    '这条消息会留在通知中心，有空时再回来看看就好。需要去记录或调整设置时，可以使用下方的入口，按自己的节奏完成。',
    '纳瓦咪会把提醒整理在这里，不用担心错过一闪而过的系统横幅。打开读过后，小圆点就会消失；还想留着提醒自己，也可以重新标记为未读。',
  ], [
    'This message stays in your notification centre, ready whenever you have a moment. Use the link below if you want to add a record or adjust a setting, at your own pace.',
    'Nava keeps reminders here so you can return after a system banner disappears. Opening a message clears its unread dot; you can mark it unread again later.',
  ]],
  logged_fried_food: [[
    '如果今天想换个口味，不妨选几种平时吃着舒服的水果，做一小碗清爽的水果捞。保留水果本来的味道就很好，不必再额外加很多糖浆。',
    '水果是日常搭配的一部分，不需要用它替代正餐，也不用为了上一餐补偿自己。按平时的节奏吃饭，吃完愿意的话，给纳瓦咪记下今天的新搭配吧。',
  ], [
    'For a change of flavour today, try a small bowl of fruits you usually enjoy. Their own taste can be enough, without much extra syrup.',
    'Fruit can be part of your usual meals; it does not need to replace a meal or compensate for yesterday. Keep your normal routine and note any new combination you enjoyed.',
  ]],
  logged_water_check: [[
    '忙起来的时候，杯子放在手边也可能忘了记。先想想今天已经喝过哪些水，愿意的话补上大概的量就好，不需要一口气追赶数字。',
    '现在口渴的话，可以给自己倒一点水，慢慢喝。每个人的情况不同，按自己的身体感受和已有的饮水安排来，纳瓦咪不会替你设一个人人相同的目标。',
  ], [
    'A busy day can make logging easy to forget. Think about what you have already drunk and add an approximate amount if you want; there is no need to catch up to a number all at once.',
    'If you are thirsty, pour a little water and sip slowly. Follow your own needs and any existing fluid plan; Nava does not set one target for everyone.',
  ]],
  open_task: [[
    '可以先挑最容易开始的一步，把需要的材料放好，再给自己留一小段安静时间。今天不必一次清空整张清单。',
    '已经完成的事，勾一下就好；暂时做不了的，也可以改到更合适的时候。纳瓦咪陪你整理安排，不催着你把每一分钟都塞满。',
  ], [
    'Choose the easiest first step, gather what you need and leave a little quiet time for it. You do not have to empty the whole list today.',
    'Check off what is done, and move anything that needs a better time. Nava helps organise your day without filling every minute.',
  ]],
};

export function buildNotificationStory(category: NotificationCategory, body: string, locale: 'zh' | 'en', reason?: string): NotificationStory {
  const selected = copy[reason ?? ''] ?? copy[category] ?? copy.system;
  return { version: 1, locale, imageCategory: category, paragraphs: [body.trim(), ...selected[locale === 'zh' ? 0 : 1]].filter(Boolean) };
}

export function validNotificationStory(value: unknown): value is NotificationStory {
  if (!value || typeof value !== 'object') return false;
  const story = value as NotificationStory;
  return story.version === 1 && ['zh','en'].includes(story.locale) && ['sleep','nutrition','exercise','mood','focus','face','weekly','system'].includes(story.imageCategory)
    && Array.isArray(story.paragraphs) && story.paragraphs.length > 0 && story.paragraphs.length <= 12
    && story.paragraphs.every(p => typeof p === 'string' && p.length <= 4000);
}
