/* 底图：把矢量地图数据画成图。平时在后台线程（Worker）里跑，不占用手势那条线程；浏览器不支持就在页面里跑。
   数据来自 OpenFreeMap（OpenStreetMap 的资料，免费、不用 key）。只有线条和名字，怎么画由这里决定：
   只画地面、水面、绿地、道路、铁路和很淡的房子轮廓；不画店铺、车站、门牌、边界。地名交给 map.js 按空位摆。 */
(function (G) {
  'use strict';
  var SOURCE = 'https://tiles.openfreemap.org/planet';

  /* ---------- 解码（Mapbox Vector Tile，一种 protobuf） ---------- */
  var KEEP = { water: 1, waterway: 1, landcover: 1, building: 1, aeroway: 1, transportation: 1, transportation_name: 1, place: 1 };
  var utf8 = G.TextDecoder ? new G.TextDecoder() : null;
  function text(b, i, end) {
    if (utf8) return utf8.decode(b.subarray(i, end));
    for (var s = ''; i < end; i++) s += '%' + (b[i] + 256).toString(16).slice(1);
    return decodeURIComponent(s);
  }
  function Reader(b, i, end) { this.b = b; this.i = i || 0; this.end = end == null ? b.length : end; }
  Reader.prototype.int = function () {
    var r = 0, m = 1, c;
    do { c = this.b[this.i++]; r += (c & 127) * m; m *= 128; } while (c > 127);
    return r;
  };
  // 逐个字段：fn(编号, 数值或 [起, 止])
  Reader.prototype.each = function (fn) {
    while (this.i < this.end) {
      var k = this.int(), t = k & 7, n;
      if (t === 0) fn(k >> 3, this.int());
      else if (t === 2) { n = this.int(); this.i += n; fn(k >> 3, [this.i - n, this.i]); }
      else { n = t === 5 ? 4 : 8; this.i += n; fn(k >> 3, null); }
    }
  };
  function value(b, at) {
    var v = null;
    new Reader(b, at[0], at[1]).each(function (f, x) {
      if (f === 1) v = text(b, x[0], x[1]);
      else if (f === 6) v = x % 2 ? -(x + 1) / 2 : x / 2;
      else if (x !== null) v = x;
    });
    return v;
  }
  /* 几何：[x, y, x, y…]，ends 记每一段到哪里为止。面的每一圈首尾相接由画图时补上 */
  function geometry(b, at, out) {
    var r = new Reader(b, at[0], at[1]), x = 0, y = 0;
    while (r.i < r.end) {
      var c = r.int(), n = c >> 3;
      if ((c & 7) === 7) continue;
      if ((c & 7) === 1 && out.xy.length > (out.ends[out.ends.length - 1] || 0)) out.ends.push(out.xy.length);
      while (n--) {
        var p = r.int(), q = r.int();
        x += p % 2 ? -(p + 1) / 2 : p / 2;
        y += q % 2 ? -(q + 1) / 2 : q / 2;
        out.xy.push(x, y);
      }
    }
    if (out.xy.length > (out.ends[out.ends.length - 1] || 0)) out.ends.push(out.xy.length);
    return out;
  }

  /* ---------- 一块数据 → 按画法分好组的线和面，加上地名 ---------- */
  var ROAD = {
    motorway: 'motorway', motorway_link: 'secondary', trunk: 'motorway', trunk_link: 'secondary', primary: 'primary', primary_link: 'secondary',
    secondary: 'secondary', secondary_link: 'tertiary', tertiary: 'tertiary', tertiary_link: 'minor', minor: 'minor', busway: 'minor', service: 'service', rail: 'rail', pier: 'pier'
  };
  function group(layer, t) {
    if (layer === 'water') return t.brunnel === 'tunnel' ? '' : 'water';
    if (layer === 'waterway') return t.brunnel === 'tunnel' ? '' : t.class === 'river' || t.class === 'canal' ? 'river' : '';
    if (layer === 'landcover') return t.class === 'wood' || t.class === 'grass' ? 'green' : '';
    if (layer === 'building') return 'building';
    if (layer === 'aeroway') return t.class === 'runway' ? 'runway' : '';
    if (layer !== 'transportation') return '';
    var g = t.subclass === 'pedestrian' ? 'minor' : ROAD[t.class] || '';
    return g && t.brunnel === 'tunnel' ? (g === 'motorway' || g === 'primary' ? 'tunnel' : '') : g;
  }
  function decode(buf) {
    var b = new Uint8Array(buf), out = { parts: {}, places: [], roads: [] };
    new Reader(b).each(function (f, at) {
      if (f !== 3) return;
      var name = '', keys = [], vals = [], feats = [], extent = 4096;
      new Reader(b, at[0], at[1]).each(function (g, x) {
        if (g === 1) name = text(b, x[0], x[1]);
        else if (g === 2) feats.push(x);
        else if (g === 3) keys.push(x);
        else if (g === 4) vals.push(x);
        else if (g === 5) extent = x;
      });
      if (!KEEP[name]) return;
      keys = keys.map(function (x) { return text(b, x[0], x[1]); });
      var want = keys.map(function (k) { return /^(class|subclass|brunnel|rank|name|name:zh|name:latin)$/.test(k); }), read = [];
      feats.forEach(function (x) {
        var tags = {}, type = 0, geo = null;
        new Reader(b, x[0], x[1]).each(function (g, v) {
          if (g === 3) type = v;
          else if (g === 4) geo = v;
          else if (g === 2) for (var r = new Reader(b, v[0], v[1]); r.i < r.end;) {
            var k = r.int(), q = r.int();
            if (want[k]) tags[keys[k]] = read[q] !== undefined ? read[q] : (read[q] = value(b, vals[q]));
          }
        });
        if (!geo) return;
        if (name === 'place') { place(tags, geometry(b, geo, { xy: [], ends: [] }).xy, extent, out.places); return; }
        if (name === 'transportation_name') { if (type === 2) road(tags, geometry(b, geo, { xy: [], ends: [] }), extent, out.roads); return; }
        var id = group(name, tags);
        if (id) { geometry(b, geo, out.parts[id] || (out.parts[id] = { xy: [], ends: [] })); out.parts[id].extent = extent; }
      });
    });
    Object.keys(out.parts).forEach(function (k) { out.parts[k].xy = Int16Array.from(out.parts[k].xy); });
    return out;
  }

  /* ---------- 名字 ---------- */
  var T2S = '硤硖內内勻匀弔吊戶户冊册氾泛丟丢亙亘兇凶吒咤汙污汎泛佇伫佔占佈布兌兑別别刪删吳吴呂吕吶呐囪囱壯壮夾夹妝妆決决沖冲沒没沍冱災灾禿秃見见貝贝車车阪坂並并亞亚來来併并侖仑兒儿兩两協协卹恤姍姗姊姐屆届岡冈彿佛拋抛於于昇升東东歿殁況况爭争狀状秈籼糾纠羋芈臥卧軋轧長长門门俠侠侶侣係系侷局兗兖剎刹剋克則则勁劲卻却奐奂姪侄姦奸屍尸帥帅彥彦後后恆恒柵栅洶汹洩泄為为盃杯紂纣紅红紀纪紉纫紇纥約约紆纡苧苎計计訂订訃讣貞贞負负軍军軌轨閂闩韋韦頁页風风飛飞倣仿倖幸倆俩們们倀伥俱具個个倫伦倉仓凍冻剛刚剝剥員员娛娱孫孙宮宫峽峡島岛峴岘師师庫库徑径恥耻悅悦挾挟時时晉晋書书氣气涇泾浹浃烏乌狹狭狽狈畝亩皰疱砲炮祕秘紡纺紗纱紋纹純纯紐纽紕纰級级紜纭納纳紙纸紛纷脅胁脈脉芻刍荊荆茲兹記记訐讦討讨訌讧訕讪訊讯託托訓训訖讫豈岂財财貢贡軒轩軔轫迴回釘钉針针釗钊釙钋閃闪陣阵陝陕陘陉陞升隻只飢饥馬马鬥斗偽伪偉伟偵侦側侧務务動动區区參参啞哑問问唸念國国堅坚堊垩執执夠够婁娄婦妇專专將将屜屉崢峥崑昆崙仑崗岗帶带帳帐張张強强從从徠徕悽凄悵怅捲卷掃扫掛挂捫扪掄抡掙挣採采捨舍敗败啟启敘叙斬斩晝昼勗勖桿杆棄弃梔栀條条梟枭殺杀毬球氫氢涼凉淺浅淵渊淒凄淚泪淪沦淨净牽牵猙狰現现產产畢毕異异眾众絆绊絃弦統统紮扎紹绍紼绋絀绌細细紳绅組组終终紲绁紱绂缽钵習习脣唇脫脱莢荚莖茎莊庄莧苋處处術术袞衮覓觅規规訪访訝讶訣诀訥讷許许設设訟讼訛讹訢䜣販贩責责貫贯貨货貪贪貧贫軛轭軟软這这連连逕迳釵钗釦扣釣钓釧钏釩钒閉闭陳陈陸陆陰阴頂顶頃顷魚鱼鳥鸟鹵卤麥麦傢家備备傑杰傖伧傘伞凱凯剴剀創创勞劳勝胜勛勋喪丧單单喲哟喚唤喬乔喫吃圍围堯尧場场報报堝埚壺壶媧娲尋寻嵐岚幀帧幃帏幾几廁厕廂厢廄厩復复惡恶悶闷愜惬惻恻惱恼揀拣揮挥換换揚扬棗枣棟栋棧栈棲栖欽钦殘残殼壳氬氩湧涌湊凑減减渦涡湯汤測测渾浑渙涣無无猶犹琺珐畫画痙痉痠酸發发盜盗睏困硯砚稈秆稅税筆笔筍笋絞绞結结絨绒絕绝絲丝絡络給给絢绚絰绖絳绛肅肃腎肾脹胀菸烟華华萊莱萇苌虛虚視视註注詠咏評评詞词証证詁诂詔诏詛诅詐诈詆诋訴诉診诊訶诃詖诐貯贮貼贴貳贰貽贻賁贲費费賀贺貴贵買买貶贬貿贸貸贷軻轲軸轴軼轶週周進进郵邮鄉乡鈔钞鈕钮鈣钙鈉钠鈞钧鈍钝鈐钤鈑钣閔闵閏闰開开閑闲間间閒闲閎闳隊队階阶陽阳隄堤雲云韌韧項项順顺須须飪饪飯饭飩饨飲饮飭饬馮冯馭驭黃黄亂乱傭佣債债傳传僅仅傾倾傷伤傯偬僇戮剷铲勢势匯汇嗎吗嗇啬嗚呜嗆呛園园圓圆塗涂塚冢塊块塢坞塒埘塋茔奧奥媽妈媼媪幹干廈厦弒弑彙汇徬彷愛爱慄栗慍愠愾忾愴怆愷恺搾榨損损搶抢搖摇搗捣搆构暉晖暈晕暘旸會会業业極极楊杨楨桢楓枫歲岁毀毁溝沟滅灭溼湿溫温準准滄沧煙烟煩烦煉炼煬炀煥焕爺爷獅狮瑯琅琿珲當当盞盏睞睐睪睾睜睁祿禄萬万稜棱稟禀節节筧笕粵粤經经絹绢綑捆綁绑綏绥絛绦義义羨羡聖圣腸肠腳脚腫肿腦脑葷荤葦苇葉叶萵莴虜虏號号蛻蜕蜆蚬補补裝装裡里裊袅詫诧該该詳详試试詩诗詰诘誇夸詼诙詣诣誠诚話话誅诛詭诡詢询詮诠詬诟賊贼資资賈贾賄贿貲赀賃赁賂赂賅赅跡迹跤交較较載载軾轼輊轾農农運运遊游達达違违過过鄒邹鈷钴鉗钳鈸钹鈽钸鉀钾鈾铀鉛铅鉋铇鉤钩鉑铂鈴铃鉉铉鉍铋鉅钜鈹铍鈿钿鉚铆閘闸隕陨雋隽電电預预頑顽頓顿頊顼頒颁頌颂飼饲飴饴飽饱飾饰馳驰馱驮馴驯鳩鸠僥侥僕仆僑侨僱雇劃划匱匮厭厌嘗尝嘔呕嘆叹嘍喽嘖啧嗶哔團团圖图塵尘墊垫塹堑壽寿夥伙夢梦奪夺奩奁嫗妪寧宁實实寢寝對对屢屡嶄崭嶇岖幣币幗帼彆别徹彻慇殷態态慣惯慟恸慚惭慘惨摟搂摺折摑掴摻掺暢畅榮荣槓杠構构槍枪氳氲滾滚漬渍漢汉滿满滯滞漸渐漲涨漣涟滬沪漁渔滲渗滌涤滷卤熒荧爾尔犖荦獄狱瑤瑶瑣琐瑪玛瘧疟瘍疡瘋疯瘓痪盡尽監监碩硕禎祯禍祸種种稱称窪洼窩窝箋笺箝钳箏筝箇个綻绽綰绾綜综綽绰綾绫綠绿緊紧綴缀網网綱纲綺绮綢绸綿绵綵彩綸纶維维緒绪緇缁綬绶罰罚聞闻臺台與与蓆席蒞莅蓋盖蓀荪蒐搜蒼苍蝕蚀製制誦诵誌志語语誣诬認认誡诫誤误說说誥诰誨诲誘诱誑诳誚诮貍狸賓宾賑赈賒赊趙赵趕赶跼局輔辅輒辄輕轻輓挽遠远遜逊遙遥遞递鉸铰銀银銅铜銘铭銖铢鉻铬銓铨銜衔銨铵銑铣閡阂閨闺閩闽閣阁閥阀際际頗颇領领颯飒颱台餃饺餅饼餌饵餉饷駁驳骯肮鳴鸣鳶鸢鳳凤麼么齊齐億亿儀仪價价儂侬儈侩儉俭凜凛劇剧劉刘劍剑劊刽厲厉嘮唠嘩哗噓嘘噴喷嘯啸嘰叽墳坟墜坠墮堕嫻娴嬋婵嫵妩嬌娇嬈娆寬宽審审寫写層层嶔嵚幟帜廢废廚厨廟庙廝厮廣广廠厂彈弹徵征慶庆慮虑憂忧慼戚慫怂慾欲憐怜憫悯憚惮憤愤憮怃摯挚撲扑撈捞撐撑撥拨撓挠撫抚撚捻撢掸撳揿敵敌數数暫暂暱昵樣样槨椁樁桩樞枢標标樓楼槳桨樂乐樅枞樑梁歐欧歎叹殤殇毆殴漿浆潑泼潔洁澆浇潛潜潰溃潤润澗涧潯浔熱热獎奖瑩莹瘡疮皚皑皺皱盤盘瞇眯確确碼码穀谷窯窑窮穷範范締缔練练緯纬緻致緘缄緬缅緝缉編编緣缘線线緞缎緩缓綞缍緙缂緲缈緹缇罵骂罷罢膠胶膚肤蓮莲蔭荫蔣蒋蔔卜蔥葱蝦虾蝸蜗蝨虱衛卫衝冲複复誼谊諒谅談谈諄谆誕诞請请諸诸課课諉诿諂谄調调誰谁論论諍诤誶谇誹诽諛谀豎竖豬猪賠赔賞赏賦赋賤贱賬账賭赌賢贤賣卖賜赐質质賡赓踐践踡蜷輝辉輛辆輟辍輩辈輦辇輪轮輜辎輞辋輥辊適适遷迁鄰邻鄭郑鄧邓醃腌鋅锌銻锑銷销鋪铺銬铐鋤锄鋁铝銳锐銼锉鋒锋鋇钡鋰锂銲焊閭闾閱阅鞏巩頡颉頜颌颳刮養养餓饿餒馁餘余駝驼駐驻駟驷駛驶駑驽駕驾駒驹駙驸髮发鬧闹魷鱿魯鲁鴆鸩鴉鸦麩麸齒齿儘尽儔俦儐傧儕侪冪幂劑剂勳勋噹当噸吨噥哝噯嗳墾垦壇坛奮奋嬝袅學学導导憲宪憑凭憊惫懍懔憶忆戰战擁拥擋挡撻挞據据擄掳擇择撿捡擔担撾挝曆历曉晓曄晔曇昙樸朴樺桦橫横樹树橢椭橋桥機机橈桡歷历澱淀濃浓澤泽濁浊澦滪澠渑熾炽燉炖燐磷燒烧燈灯燙烫燜焖燄焰獨独璣玑甌瓯瘺瘘盧卢瞞瞒磚砖磧碛禦御積积穎颖穌稣窺窥築筑篤笃篩筛縊缢縑缣縈萦縛缚縣县縞缟縝缜縉缙縐绉膩腻興兴艙舱蕩荡蕭萧蕪芜螞蚂螢萤褲裤親亲覦觎諦谛諺谚諫谏諱讳謀谋諜谍諧谐諮谘諾诺謁谒謂谓諷讽諭谕諳谙諶谌諼谖貓猫賴赖踴踊輻辐輯辑輸输輳辏辦办選选遲迟遼辽遺遗鄴邺錠锭錶表鋸锯錳锰錯错錢钱鋼钢錫锡錄录錚铮錐锥錦锦錡锜錕锟錮锢錙锱閻阎隨随險险霑沾靜静靦腼頰颊頸颈頻频頷颔頭头頹颓頤颐館馆餞饯餛馄餡馅餚肴駭骇駢骈駱骆鬨哄鮑鲍鴕鸵鴣鸪鴦鸯鴨鸭鴒鸰鴛鸳龍龙龜龟優优償偿儲储勵励嚀咛嚐尝嚇吓壓压壎埙嬰婴嬪嫔嬤嬷尷尴屨屦嶼屿嶺岭嶸嵘幫帮彌弥應应懇恳戲戏擊击擠挤擰拧擬拟擱搁斂敛斃毙曖暧檔档檢检檜桧櫛栉檣樯殮殓氈毡濘泞濱滨濟济濤涛濫滥澀涩濬浚濕湿濰潍營营燦灿燭烛燬毁燴烩牆墙獰狞獲获環环璦瑷癆痨療疗盪荡瞭了矯矫磯矶禪禅簍篓糞粪糝糁縮缩績绩繆缪縷缕縲缧繃绷縫缝總总縱纵繅缫縴纤縹缥縵缦聲声聰聪聯联聳耸膿脓膽胆臉脸膾脍臨临舉举艱艰薑姜薔蔷薊蓟虧亏螻蝼蟈蝈褻亵褸褛覬觊謎谜謗谤謙谦講讲謊谎謠谣謝谢謄誊謐谧賺赚賽赛購购賸剩賻赙趨趋轄辖輾辗轂毂轅辕輿舆還还邁迈醞酝醜丑鍍镀鎂镁錨锚鍵键鍊炼鍥锲鍋锅錘锤鍾钟鍬锹鍛锻鍰锾鍚钖鍔锷闊阔闋阕闌阑闈闱闆板隱隐隸隶雖虽韓韩顆颗颶飓餵喂騁骋駿骏鮮鲜鮫鲛鮪鲔鮭鲑鴻鸿鴿鸽點点齋斋叢丛嚕噜嚮向壙圹壘垒嬸婶懣懑擴扩擲掷擾扰攆撵擺摆擻擞擷撷斷断檳槟櫃柜檻槛檸柠檮梼檯台歟欤歸归殯殡瀉泻瀋沈濾滤瀆渎濺溅瀏浏燻熏燼烬燾焘獷犷獵猎甕瓮癘疠癒愈瞼睑礎础禮礼穡穑穢秽穠秾竄窜竅窍簫箫簞箪簣篑簡简糧粮織织繕缮繞绕繚缭繡绣繒缯罈坛翹翘職职聶聂臍脐臏膑舊旧薩萨藍蓝藉借薺荠薦荐蟯蛲蟬蝉蟲虫覲觐觴觞謨谟謹谨謬谬謫谪豐丰贅赘蹣蹒蹤踪蹟迹蹕跸軀躯轉转轍辙邇迩醫医醬酱釐厘鎔镕鎊镑鎖锁鎢钨鎳镍鎮镇鎬镐鎰镒鎘镉鎚锤鎗枪闔阖闖闯闐阗闕阙離离雜杂雙双雛雏雞鸡額额顏颜題题顎颚顓颛颺飏餾馏餿馊餽馈騎骑鬆松魎魉鯊鲨鯉鲤鯽鲫鯀鲧鵑鹃鵝鹅鵠鹄鼕冬嚥咽壞坏壟垄壢坜寵宠龐庞廬庐懲惩懷怀懶懒攏拢曠旷櫥橱櫝椟櫚榈櫓橹瀟潇瀨濑瀝沥瀕濒瀘泸爍烁牘牍犢犊獸兽獺獭璽玺瓊琼疇畴癟瘪癡痴礙碍禱祷穫获穩稳簾帘簽签簷檐繫系繭茧繹绎繩绳繪绘羅罗繳缴羶膻臘腊藝艺藪薮藥药藷薯蟻蚁蠅蝇蠍蝎襠裆襖袄譁哗譜谱識识證证譚谭譎谲譏讥譙谯贈赠贊赞蹺跷轔辚轎轿辭辞邊边醱酦鏡镜鏑镝鏟铲鏃镞鏈链鏜镗鏝镘鏢镖鏍镙鏘锵鏤镂鏗铿鏨錾關关隴陇難难霧雾韜韬韻韵類类願愿顛颠颼飕饅馒饉馑騖骛騙骗鬍胡鯨鲸鯧鲳鯖鲭鯛鲷鶉鹑鵡鹉鵲鹊鵪鹌鵬鹏麗丽麴麹勸劝嚨咙嚶嘤嚴严孃娘寶宝懸悬懺忏攔拦攙搀朧胧櫬榇瀾澜瀰弥瀲潋爐炉獻献瓏珑癢痒癥症礦矿礪砺礬矾礫砾竇窦競竞籌筹籃篮糰团辮辫繽缤繼继罌罂臚胪艦舰藹蔼藺蔺蘆芦蘋苹蘇苏蘊蕴蠔蚝襤褴覺觉觸触議议譯译譟噪譫谵贏赢贍赡躉趸躂跶釋释鐘钟鐃铙鏽锈闡阐飄飘饒饶饑饥騫骞騰腾騷骚鰓鳃鰍鳅鹹咸麵面黨党齟龃齣出齡龄儷俪儸㑩囁嗫囀啭囂嚣屬属懼惧懾慑攝摄攜携斕斓櫻樱欄栏櫺棂殲歼爛烂犧牺瓔璎癩癞矓眬籐藤纏缠續续蘭兰蘚藓蠣蛎蠟蜡襪袜襬䙓覽览譴谴護护譽誉贓赃躊踌躍跃躋跻轟轰辯辩鐮镰鐳镭鐵铁鐺铛鐸铎鐲镯鐫镌闢辟響响顧顾顥颢饗飨驅驱驃骠驀蓦騾骡髏髅鰭鳍鰥鳏鶯莺鶴鹤鷂鹞齜龇齦龈齧啮儼俨儻傥囈呓囉啰孿孪巔巅巒峦彎弯攤摊權权歡欢灑洒灘滩玀猡疊叠癮瘾癬癣籠笼籟籁聾聋聽听臟脏襲袭襯衬讀读贖赎贗赝躑踯躓踬轡辔酈郦鑄铸鑑鉴鑒鉴霽霁韃鞑韁缰顫颤驕骄驍骁髒脏鬚须鱉鳖鰱鲢鰾鳔鰻鳗鷓鹧鷗鸥鼴鼹齬龉齪龊龔龚巖岩戀恋攣挛攪搅曬晒瓚瓒竊窃籤签纓缨纖纤纔才臢臜蘿萝蠱蛊變变邐逦邏逻鑣镳鑠铄靨靥顯显饜餍驚惊驛驿驗验體体鱔鳝鱗鳞鱖鳜鷥鸶黴霉囑嘱壩坝攬揽癱瘫癲癫羈羁蠶蚕讓让讒谗讖谶艷艳贛赣釀酿靂雳靈灵靄霭顰颦驟骤鬢鬓魘魇鱟鲎鷹鹰鷺鹭鹼碱鹽盐鼇鳌齷龌齲龋廳厅欖榄灣湾籬篱籮箩蠻蛮觀观躡蹑釁衅鑲镶鑰钥顱颅饞馋髖髋黌黉灤滦矚瞩讚赞鑷镊韉鞯驢驴驥骥纜缆讜谠躪躏釅酽鑽钻鑾銮鑼锣鱷鳄鱸鲈黷黩豔艳鑿凿鸚鹦驪骊鬱郁鸛鹳鸞鸾籲吁鰂鲗', simple = {};
  for (var i = 0; i < T2S.length; i += 2) simple[T2S[i]] = T2S[i + 1];
  function label(t) { // 有中文用中文，统一成简体；没有才用原名
    var s = String(t['name:zh'] || t.name || '').split(/[\/;]/)[0].trim(), han = /[\u3400-\u9fff][\u3400-\u9fff\d·（）()]*/.exec(s);
    if (!han) return t['name:zh'] ? s : String(t['name:latin'] || s);
    return han[0].replace(/./g, function (c) { return simple[c] || c; });
  }
  var PLACES = { city: 1, town: 1, suburb: 1, quarter: 1, neighbourhood: 1, village: 1 };
  function place(t, xy, extent, out) {
    if (!PLACES[t.class] || xy[0] < 0 || xy[1] < 0 || xy[0] >= extent || xy[1] >= extent) return; // 边上重复的归隔壁那块
    var n = label(t).replace(/(.)(街道|地区)$/, '$1');
    // “宜川路街道”这类用路名命名的街道办：不写，免得被当成路
    if (n && !/[路街道]$/.test(n)) out.push({ n: n, c: t.class, k: t.rank || 99, x: xy[0] / extent, y: xy[1] / extent });
  }
  // 路名写在一段够直的路中间：从中点往两头走，拐弯超过 12 度就停
  function road(t, g, extent, out) {
    var c = ROAD[t.class], n = t.name && c && c !== 'service' && c !== 'rail' && c !== 'pier' ? label(t) : '';
    if (!n || /出口|入口|匝道|隧道|高架|快速|绕道|天桥|立交/.test(n)) return;
    var best = null, from = 0;
    g.ends.forEach(function (end) {
      var seg = [], i;
      for (i = from; i < end - 2; i += 2) seg.push(Math.atan2(g.xy[i + 3] - g.xy[i + 1], g.xy[i + 2] - g.xy[i]));
      for (var a = 0; a < seg.length;) {
        var z = a + 1;
        while (z < seg.length && Math.abs(Math.atan2(Math.sin(seg[z] - seg[a]), Math.cos(seg[z] - seg[a]))) < 0.21) z++;
        var x0 = g.xy[from + a * 2], y0 = g.xy[from + a * 2 + 1], x1 = g.xy[from + z * 2], y1 = g.xy[from + z * 2 + 1], l = Math.hypot(x1 - x0, y1 - y0);
        if (!best || l > best.l) best = { l: l, x: (x0 + x1) / 2, y: (y0 + y1) / 2, a: Math.atan2(y1 - y0, x1 - x0) };
        a = z;
      }
      from = end;
    });
    if (best && best.x >= 0 && best.y >= 0 && best.x < extent && best.y < extent)
      out.push({ n: n, c: c, x: best.x / extent, y: best.y / extent, a: best.a, l: best.l / extent });
  }

  /* ---------- 画 ---------- */
  var COLOR = {
    dark: { land: '#222327', green: '#26332d', water: '#0e1822', building: '#2a2b30', rail: '#141518', tunnel: '#34363d', pier: '#222327', runway: '#34363d', service: '#383a42', minor: '#41434c', tertiary: '#4b4e58', secondary: '#535661', primary: '#5a5d69', motorway: '#626572' },
    light: { land: '#f1f1f3', green: '#dbe8dc', water: '#c3d6e4', building: '#e8e8eb', rail: '#c9cad0', tunnel: '#e2e3e8', pier: '#f1f1f3', runway: '#e0e1e6', service: '#ffffff', minor: '#ffffff', tertiary: '#ffffff', secondary: '#ffffff', primary: '#ffffff', motorway: '#ffffff' }
  };
  // 每种路在各个缩放级别画多宽（屏幕像素），中间按比例推
  var WIDTH = {
    motorway: [5, 0.6, 9, 1.4, 11, 2.1, 13, 3.2, 15, 5.4, 17, 10.5, 18, 17], primary: [8, 0.5, 11, 1.4, 13, 2.4, 15, 4.5, 17, 9.5, 18, 16],
    secondary: [10, 0.5, 12, 1.3, 13, 1.9, 15, 3.8, 17, 8.5, 18, 14.5], tertiary: [11, 0.4, 13, 1.3, 15, 3, 17, 7.5, 18, 13],
    minor: [12.8, 0.4, 14, 1, 15, 1.9, 16, 3.2, 17, 5.8, 18, 10], service: [14.8, 0.4, 16, 1.2, 17, 2.4, 18, 4.5],
    rail: [11, 0.5, 14, 1, 18, 1.8], runway: [10, 1, 14, 8, 17, 60], river: [8, 0.5, 13, 1.6, 16, 6, 18, 16], pier: [13, 1, 18, 10]
  };
  WIDTH.tunnel = WIDTH.primary;
  function width(k, z) {
    var w = WIDTH[k], i;
    if (z < w[0]) return 0;
    for (i = 2; i < w.length; i += 2) if (z <= w[i]) return w[i - 1] * Math.pow(w[i + 1] / w[i - 1], (z - w[i - 2]) / (w[i] - w[i - 2]));
    return w[w.length - 1] * Math.pow(2, z - w[w.length - 2]);
  }
  var LINES = ['service', 'minor', 'tertiary', 'secondary', 'primary', 'motorway'];
  /* job：{ q（缩放级别）, px（画布边长）, k（一格数据等于画布上多少像素）, x, y（画布左上角在这块数据里的位置，按画布像素）, d（屏幕精度）, dark } */
  function paint(ctx, tile, job) {
    var C = COLOR[job.dark ? 'dark' : 'light'], full = job.px;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = C.land;
    ctx.fillRect(0, 0, full, full);
    if (!tile) return;
    function path(p, close) {
      var k = job.k * 4096 / p.extent, xy = p.xy, i = 0, e, end, x, y;
      ctx.beginPath();
      for (e = 0; e < p.ends.length; e++) {
        end = p.ends[e];
        // 整段都在画布外就跳过，放得很大时能省掉九成的线
        var a = 1e9, b = -1e9, c = 1e9, d = -1e9, j;
        for (j = i; j < end; j += 2) { if (xy[j] < a) a = xy[j]; if (xy[j] > b) b = xy[j]; if (xy[j + 1] < c) c = xy[j + 1]; if (xy[j + 1] > d) d = xy[j + 1]; }
        if (b * k - job.x < -80 || a * k - job.x > full + 80 || d * k - job.y < -80 || c * k - job.y > full + 80) { i = end; continue; }
        for (j = i; j < end; j += 2) {
          x = xy[j] * k - job.x; y = xy[j + 1] * k - job.y;
          if (j === i) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        if (close) ctx.closePath();
        i = end;
      }
    }
    function fill(id) { var p = tile.parts[id]; if (p) { path(p, true); ctx.fillStyle = C[id]; ctx.fill(); } }
    function line(id, extra, color) {
      var p = tile.parts[id], w = p && width(id, job.q);
      if (!w) return;
      path(p);
      ctx.lineWidth = (w + (extra || 0)) * job.d;
      ctx.strokeStyle = color || C[id];
      ctx.stroke();
    }
    ctx.lineCap = ctx.lineJoin = 'round';
    fill('green');
    line('river', 0, C.water);
    fill('water');
    var pier = tile.parts.pier;
    if (pier && job.q >= 13) line('pier');
    line('runway');
    if (job.q >= 16) fill('building');
    ctx.lineCap = 'butt';
    if (job.q < 15.5) line('tunnel'); // 过江、过海的隧道：远看有用，放大到街道级就不画了
    line('rail');
    ctx.lineCap = 'round';
    if (!job.dark) LINES.forEach(function (id) { if (width(id, job.q) > 1.2) line(id, 1.2, '#d9dae0'); }); // 浅色地图上白色的路要描一圈边才看得出来
    LINES.forEach(function (id) { line(id); });
  }

  /* ---------- 收活、下载、画完交回去 ----------
     收：{ id, v（数据级别）, tx, ty, …画法 } 或 { drop: id }；回：{ id, img（或 cv）, names }，下载失败回 { id, fail } */
  function serve(post, canvas) {
    var tiles = new Map(), jobs = {}, info = null, told = {};
    function where() { // 数据每周更新一次，地址里带着日期，先问一声现在是哪一版
      if (!info) info = fetch(SOURCE).then(function (r) { if (!r.ok) throw r; return r.json(); }).then(function (j) { return j.tiles[0]; });
      info.catch(function () { info = null; });
      return info;
    }
    function need(key, job) {
      var t = tiles.get(key);
      if (t) { tiles.delete(key); tiles.set(key, t); return t; }
      t = { wait: 0, done: false, stop: G.AbortController ? new G.AbortController() : null };
      t.data = where().then(function (url) {
        return fetch(url.replace('{z}', job.v).replace('{x}', job.tx).replace('{y}', job.ty), t.stop ? { signal: t.stop.signal } : {});
      }).then(function (r) {
        if (r.status === 204 || r.status === 404) return null;
        if (!r.ok) throw r;
        return r.arrayBuffer();
      }).then(function (b) { t.done = true; return b && b.byteLength ? decode(b) : null; });
      t.data.catch(function () { if (tiles.get(key) === t) tiles.delete(key); });
      tiles.set(key, t);
      if (tiles.size > 48) tiles.forEach(function (o, k) { if (tiles.size > 48 && o.done) tiles.delete(k); });
      return t;
    }
    return function (job) {
      if (job.drop) {
        var old = jobs[job.drop];
        delete jobs[job.drop];
        if (old && !--old.t.wait && !old.t.done && old.t.stop) { tiles.delete(old.key); old.t.stop.abort(); } // 没人要了就别下载了
        return;
      }
      var key = job.v + '/' + job.tx + '/' + job.ty, t = need(key, job);
      t.wait++;
      jobs[job.id] = { t: t, key: key };
      t.data.then(function (tile) {
        if (!jobs[job.id]) return;
        delete jobs[job.id];
        t.wait--;
        var cv = canvas(job.px), ctx = cv.getContext('2d', { alpha: false }), msg = { id: job.id, key: key };
        paint(ctx, tile, job);
        if (!told[key]) { told[key] = 1; msg.names = tile ? { places: tile.places, roads: tile.roads } : { places: [], roads: [] }; }
        if (cv.transferToImageBitmap) { msg.img = cv.transferToImageBitmap(); post(msg, [msg.img]); }
        else { msg.cv = cv; post(msg); }
      }, function () {
        if (!jobs[job.id]) return;
        delete jobs[job.id];
        post({ id: job.id, fail: true });
      });
    };
  }

  G.ShidanBase = { serve: serve, decode: decode, label: label, width: width };
  if (typeof document === 'undefined' && G.postMessage && G.OffscreenCanvas) {
    var run = serve(function (m, move) { G.postMessage(m, move || []); }, function (px) { return new G.OffscreenCanvas(px, px); });
    G.onmessage = function (e) { run(e.data); };
  }
})(typeof self !== 'undefined' ? self : window);
