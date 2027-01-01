export const chanSize=c=>c.size===0?'no slots':typeof c.size==='number'?c.size.toLocaleString('en-US')+(c.size===1?' slot':' slots'):'size set by '+c.size
export const chanFlow=c=>[c.from.length&&'filled by '+c.from.join(', '),c.to.length&&'emptied by '+c.to.join(', '),c.made&&'made in '+c.made].filter(Boolean).join(', ')
export const chanFull=c=>c.full==='waits'?(c.size===0?'every send waits for a receiver':'sender waits when full'):c.full==='skips'?'sender never waits: skips when full':''
