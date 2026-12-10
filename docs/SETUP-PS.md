# د ZATA AI د نصب لارښود

تر ژوندۍ نصب وروسته Worker او Cron په Cloudflare کې چلېږي. موبایل او کمپیوټر د بوټ د دوام لپاره چالان ساتلو ته اړتیا نه لري.

## ۱. وړیا حساب او شخصي Repository

1. د Cloudflare په Dashboard کې **Workers Free** وګورئ. د Workers، D1 او Cron خالي ظرفیت تایید کړئ. که د حساب د تنظیم پر مهال د پیسو غوښتنه کېږي، هماغلته ودرېږئ. **Paid plan** او د پیسو طریقه مه فعالوئ.
2. په GitHub کې د `ZabiZiar` له حسابه یو خالي **Private** repository د `ZATA-AI` په نوم جوړ کړئ. که په همدې نوم repository مخکې موجود وي، لومړی یې فایلونه او branch وګورئ.
3. د پروژې ZIP پر کمپیوټر خلاص کړئ، Node.js 24 نصب کړئ او له پروژې فولډره لاندې کمانډونه وچلوئ. د GitHub لپاره `git init -b main`، `git add .` او `git commit -m "Add ZATA AI"` وکاروئ. په خالي repository کې origin برابر او `git push -u origin main` وچلوئ. د ZIP دننه اصلي کوډ، لارښود او migrations موجود دي.

```bash
npm ci
npm run check
npm test
npm run build
```

## ۲. Telegram BotFather

1. په Telegram کې د رسمي [@BotFather](https://t.me/BotFather) له لارې `/newbot` وکاروئ. دا پروژه جلا بوټ غواړي.
2. نوی بوټ په شخصي چټ کې پرانیزئ او `/start` واستوئ. د BotFather Token یوازې په شخصي terminal او Cloudflare Secrets کې دننه کړئ. په ChatGPT، GitHub، browser URL یا screenshot کې یې مه شریکوئ.
3. که خپل عددي Telegram ID درسره نشته، لاندې کمانډ د نوي خالي بوټ لپاره تر Webhook مخکې وچلوئ. Token په terminal کې پټ داخلېږي. د کمانډ ځانګړی پیغام خپل نوي بوټ ته په شخصي چټ کې واستوئ. ښودل شوی `OWNER_TELEGRAM_ID` وساتئ.

```bash
node scripts/webhook.mjs --owner-id
```

## ۳. Cloudflare Workers او D1

په Windows کې دا مرحلې د PowerShell، WSL یا Git Bash له لارې ترسره کړئ. په PowerShell کې د `cp` پر ځای `Copy-Item` هم کارولای شئ.

```bash
npx wrangler login
npx wrangler whoami
npx wrangler d1 create zata-ai
cp wrangler.example.jsonc wrangler.jsonc
```

په `wrangler.jsonc` کې د D1 ترلاسه شوی ID د نمونه ID پر ځای ولیکئ. په Cloudflare کې د Workers لپاره وړیا `workers.dev` subdomain برابر کړئ. د `PUBLIC_ORIGIN` ارزښت خپل HTTPS Worker URL وټاکئ، لکه `https://zata-ai.YOUR-SUBDOMAIN.workers.dev`. وروستی slash مه اچوئ. د `TELEGRAM_BOT_USERNAME` ارزښت د بوټ username ولیکئ. `AI_ENABLED=false` د لومړي نصب لپاره پرېږدئ.

```bash
npx wrangler d1 migrations apply zata-ai --remote
npm run deploy
```

د دې په پای کې Wrangler ښودل شوی Worker URL د `PUBLIC_ORIGIN` له ارزښت سره پرتله کړئ. که توپیر وي، setting سمه او بیا Deploy کړئ.

## ۴. Secrets او Webhook

په Cloudflare Dashboard کې **Workers & Pages → zata-ai → Settings → Variables and Secrets** ته لاړ شئ. لاندې د **Secret** په بڼه اضافه کړئ.

| نوم | څه ورکې ولیکل شي |
| --- | --- |
| TELEGRAM_BOT_TOKEN | د BotFather ورکړی Token |
| TELEGRAM_WEBHOOK_SECRET | جلا تصادفي ارزښت، لږ تر لږه ۳۲ توري، د Telegram له منل شوو تورو څخه |
| OWNER_TELEGRAM_ID | ستاسې خپل عددي Telegram ID |
| ADMIN_TELEGRAM_IDS | اختیاري، د سمون اجازه لرونکو عددي IDs په کامو بېل |
| VIEWER_TELEGRAM_IDS | اختیاري، د کتلو اجازه لرونکو عددي IDs په کامو بېل |

د Webhook لپاره ۶۴-توري Hex Secret په شخصي terminal کې جوړولای شئ. د جوړ شوي ارزښت د داخلولو پر مهال terminal مه شریکه‌وئ.

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
node scripts/webhook.mjs https://zata-ai.YOUR-SUBDOMAIN.workers.dev
```

په وروستي کمانډ کې هماغه Bot Token او د Webhook Secret داخل کړئ، څو Worker او Telegram یو شان Secret ولري. دا کمانډ `getWebhookInfo` هم کاروي. که بوټ له مخکې بل Webhook ولري، کمانډ یې په اوتومات ډول نه بدلوي.

## ۵. د مالک ننوتل او د چینل/ډلې ثبت

1. په Worker URL کې `/health` پرانیزئ. `database:true` باید راشي. د Cron لپاره پنځه دقیقې یا د trigger د خپرېدو وخت ورکړئ او بیا یې وګورئ.
2. د بوټ په شخصي چټ کې `/dashboard` واستوئ. یوځلي لینک تر دوو دقیقو معتبر دی. لینک بل چاته مه ورکوئ.
3. بوټ ته یوازې اړین admin صلاحیت ورکړئ. په چینل کې **Post Messages** د خپرونې لپاره. په supergroup کې **Restrict Members** یوازې د مالک د فعالې موقتي پالیسۍ لپاره، او د ګډون د غوښتنو لپاره **Invite Users**. د بوټ له admin کولو وروسته د مالک شخصي چټ ته د چټ عددي ID لېږل کېږي که بدلون مالک پخپله کړی وي. عددي ID په Dashboard کې ثبت کړئ.
4. لومړی `Semi-Autonomous` حالت وکاروئ. Draft جوړ کړئ او په Dashboard کې یې مخکتنه وګورئ. په واقعي چینل کې یوازې له خپلې اجازې او تایید وروسته ازموینه ترسره کړئ. د رسنۍ لپاره د مالک شخصي چټ ته عکس یا سند واستوئ او ورکړل شوی Telegram File ID په مسوده کې وکاروئ.
5. د خپرونې د ځنډولو لپاره `/pause` یا **بیړنی بند** وکاروئ. `/resume` یوازې له کتنې وروسته اجرا کړئ.
6. د AI لپاره لومړی په همدې حساب کې Free allocation او د Gemma model شتون وګورئ، بیا `AI_ENABLED=true` او Deploy. د پښتو او دري کیفیت د مسودې په مخکتنه کې وارزوئ. د AI د خطا پر مهال لاسي سمون او Rule-based کارونه دوام کوي.

### له Telegram څخه اتومات پښتو ژباړه

1. بوټ په دواړو جلا چینلونو کې **Admin** کړئ. **Post Messages** یوازې د خپرولو په چینل کې فعال کړئ.
2. که چینل په ډشبورډ کې نه ښکاري، **چینلونه → د Telegram چینل ونښلوه** کې یې `@username`، عامه `t.me` لینک یا د خصوصي چینل عددي ID ولیکئ. **وګوره او ونښلوه** د بوټ او ستاسې اجازه ګوري؛ هېڅ پوسټ نه لېږي.
3. د خپرولو چینل وټاکئ، د **له Telegram څخه پښتو ته** برخې کې سرچینه ورزیاته کړئ او یوازې هغه وخت د بیا خپرولو اجازه تایید کړئ چې واقعاً یې لرئ. د مسودو لپاره **Semi-Autonomous** او د اتومات خپرولو لپاره **Autonomous** او د مقصد **اتومات نشر** وکاروئ.
4. بوټ یوازې له نښلولو وروسته نوي پوسټونه اخلي. لومړۍ ازموینه په خصوصي چینل کې وکړئ.

[د Cloudflare Secrets رسمي لارښود](https://developers.cloudflare.com/workers/configuration/secrets/) · [Telegram Bot API](https://core.telegram.org/bots/api)

### یو پوسټ مستقیم له Telegram څخه ژباړل

هغه لیکلی پوسټ چې د ژباړې او بیا خپرولو اجازه یې لرئ، د Telegram د **Forward** په تڼۍ خپل ZATA AI بوټ ته په شخصي چټ کې واستوئ. بوټ به ستاسې د وصل شوو خپرولو چینلونو تڼۍ وښيي. مقصد وټاکئ، د پښتو ژباړې مخکتنه وګورئ او **خپور یې کړه** کېکاږئ. په سرچینه کې د بوټ ورزیاتولو ته اړتیا نشته. د اتومات AI ژباړې لپاره Workers AI باید فعال وي. د پوسټ عکس یا ویډیو هم په مخکتنه او خپاره شوي پوسټ کې ورسره وي. بوټ یوازې لیکلی Caption ژباړي. که ژباړل شوی لیک د Telegram تر حد اوږد وي، په ډشبورډ کې یې لنډ کړئ. د البوم هر عکس یا ویډیو جلا Forward کړئ. د اجازه لرونکو سرچینو اتومات لېږد هم د یوه عکس یا یوې ویډیو ملاتړ کوي.

### له شخصي چټ څخه اتومات خپرول

1. بوټ ته په خپل د خپرولو چینل کې د اډمین **Post Messages** اجازه ورکړئ.
2. د بوټ په شخصي چټ کې `/forwardsetup` ولیکئ او خپل د خپرولو چینل یو ځل وټاکئ.
3. د بیا خپرولو اجازه لرونکی پوسټ بوټ ته Forward کړئ. بوټ یې لیک پښتو ته ژباړي او له عکس یا ویډیو سره یې د خپرولو په کتار کې اچوي. د سرچینې چینل یا ګروپ ثبت ته اړتیا نشته.
4. `/forwardoff` اتومات خپرول بندوي. په کتار کې پاتې پوسټونه مسودې کېږي. `/pause` ټول خپرول ځنډوي.
