/** FIFO queue: pending lookups reserve their position. */
import { newcomerPosition } from './queue-priority.mjs';
export const MAX_REQUESTS_PER_LISTENER = 2;
export class SongQueue {
  constructor(rows = [], onChange = () => {}, max = 150, reservedForUser = () => 0) {
    this.rows = rows.filter(x=>!x.separator).map(x => ({ ...x, state: 'ready' }));
    this.nextId = Math.max(0, ...this.rows.map(x => Number(x.id) || 0)) + 1;
    this.onChange = onChange;
    this.max = max;
    this.reservedForUser = reservedForUser;
  }
  /** Only upcoming requests count. The actively playing song has already left this queue. */
  queuedBy(userId) {
    // Crossfade may temporarily remove the next song from rows before it starts.
    // Keep that reserved upcoming song charged to its requester until it becomes audible.
    return this.rows.filter(x => !x.auto && x.requestedBy === userId).length + this.reservedForUser(userId);
  }
  slotsLeft(userId) { return Math.max(0, MAX_REQUESTS_PER_LISTENER - this.queuedBy(userId)); }
  assertCanAdd(userId) {
    if (this.slotsLeft(userId) === 0) {
      throw Error('You may only have up to 2 songs in the queue at any given time. Wait until one of your songs starts playing or remove one before adding another.');
    }
  }
  addPending(url, userId, provider = 'suno', {privateSong=false}={}) {
    if (this.rows.length >= this.max) throw Error('The queue is full (150 tracks).');
    this.assertCanAdd(userId);
    const index=newcomerPosition(this.rows,userId,this.reservedForUser(userId));
    const item = { id: this.nextId++, url, provider, requestedBy: userId, private:!!privateSong, state: 'pending', title: 'Resolving link…' };
    this.rows.splice(index,0,item); this.onChange(); return item;
  }
  fulfil(id, song) {
    const item = this.rows.find(x => x.id === id);
    if (!item) return null;
    const privateSong=Boolean(item.private||song.private);
    Object.assign(item, song, { private:privateSong, state: 'ready' }); this.onChange(); return item;
  }
  /** Replace a queued link without removing the requester's existing slot.
   * A versioned ticket ensures late lookups cannot overwrite newer replacements.
   */
  beginReplace(id,userId,canManage=false){
    const item=this.rows.find(x=>x.id===id);
    if(!item)throw Error('That track has already left the queue.');
    if(item.auto || item.requestedBy!==userId)throw Error('You can only replace your own queued track.');
    const ticket=(Number(item._replaceTicket)||0)+1;
    item._replaceTicket=ticket;
    return ticket;
  }
  finishReplace(id,ticket,song){
    const item=this.rows.find(x=>x.id===id);
    if(!item||item._replaceTicket!==ticket)return null;
    const {requestedBy,auto,private:previousPrivate}=item;
    // Discard old playback hints and old votes, retaining the same ID, position and owner.
    const replacement={...song,id,requestedBy,auto:!!auto,private:!!(previousPrivate||song.private),state:'ready',_replaceTicket:ticket};
    Object.keys(item).forEach(key=>delete item[key]);
    Object.assign(item,replacement);this.onChange();return item;
  }
  cancelReplace(id,ticket){
    const item=this.rows.find(x=>x.id===id);
    if(item&&item._replaceTicket===ticket){item._replaceTicket=ticket+1;return true;}
    return false;
  }
  reject(id) {
    const before = this.rows.length;
    this.rows = this.rows.filter(x => x.id !== id);
    if (this.rows.length !== before) this.onChange();
  }
  takeReady() {
    if (this.rows[0]?.state !== 'ready') return null;
    const track = this.rows.shift(); this.onChange(); return track;
  }
  remove(id, userId, canManage = false) {
    const index = this.rows.findIndex(x => x.id === id);
    if (index < 0) throw Error('Track not found in the queue.');
    if (this.rows[index].auto || this.rows[index].requestedBy !== userId) throw Error('You can only remove your own queued song.');
    const [removed] = this.rows.splice(index, 1); this.onChange(); return removed;
  }
  // Nobody can change queue positions through public, staff, or legacy routes.
  shuffle() { throw Error('Queue order is locked. You may only remove or replace your own songs.'); }
  vote() { throw Error('Queue voting is disabled because it changes song order.'); }
  reorder() { throw Error('Queue reordering is disabled for everyone.'); }
  peek() { return this.rows[0] || null; }
  get length() { return this.rows.length; }
  snapshot() { return this.rows.map(x => ({ ...x })); }
}
