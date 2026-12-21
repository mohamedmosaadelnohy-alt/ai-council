module.exports = () => {
  const now = new Date().toISOString();
  const s = { id:'s1', folder_id:'d1', title:'خطة إطلاق القناة: فيديو طويل أم مقاطع قصيرة؟', task_text:'هل ننشر فيديو طويل أسبوعيًا أم ٣ مقاطع قصيرة؟ مع أرقام من قنوات مشابهة.', rounds:2, member_keys:['instinct','gemini','chatgpt','claude','deepseek'], status:'running', created_at:now, updated_at:now };
  localStorage.setItem('ai-council-demo-v1', JSON.stringify({folders:[{id:'d1',name:'قنوات يوتيوب',created_at:now}],sessions:[s],presets:[]}));
  const r0={id:'r0',session_id:'s1',idx:0,kind:'round0',started_at:now,closed_at:null}, r1={id:'r1',session_id:'s1',idx:1,kind:'debate',started_at:now,closed_at:null};
  const a={instinct:'نبدأ بفيديو واحد أسبوعيًا مع مقطعين قصيرين مقتطعين منه، لأن الانتظام أهم من الكمية. الميزانية الحالية تكفي أربعة فيديوهات شهريًا بجودة مقبولة.',gemini:'الانتظام أهم من الكمية، وبيانات قنوات مشابهة تؤكد أن المقاطع القصيرة تجيب خمسة وستين بالمئة من المشاهدات. تحذير: ضعف جودة الصوت هو أكبر سبب لانخفاض نسبة الاحتفاظ.',chatgpt:'أتفق أن الانتظام أهم من الكمية. مقترحي فيديو أسبوعي مع ثلاثة مقاطع قصيرة مقتطعة منه فلا عمل إضافي.',claude:'المقاطع المقتطعة هي الحل الأذكى، والعنوان هو ما يحدد النجاح. أختلف في نقطة القياس: ستة أسابيع مدة قصيرة للحكم.',deepseek:'الأرقام تقول إن ثلاثة فيديوهات شهريًا أنسب للميزانية الحالية. أتفق أن قياس النتائج بعد ستة أسابيع ضروري.'};
  const messages=Object.entries(a).map(([k,text],i)=>({id:'m'+i,session_id:'s1',round_id:'r1',member_key:k,role:'answer',content:text,sources:[],confidence:'estimated',source_mode:'browser',captured_at:new Date(Date.now()+i*60000).toISOString()}));
  localStorage.setItem('ai-council-demo-session-s1', JSON.stringify({rounds:[r0,r1],messages,attachments:[],report:null}));
};
