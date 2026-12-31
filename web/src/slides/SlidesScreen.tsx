import { useCallback, useRef, useState } from 'react'
import { message, useLoad } from '../app/hooks'
import { Confirm, Page } from '../app/ui'
import { useTeam } from '../cloud/session'
import { DeckFrame } from './DeckFrame'
import { slidesKind, splitSlides } from './parts'
import { SlideViewer } from './SlideViewer'

const cloud = () => import('../cloud/firebase')

/** One slideshow per person. The access rules let nobody else read it, admins included. */
function MySlides() {
  const { data, error, reload } = useLoad(useCallback(async () => ({ show: await (await cloud()).mySlideshow() }), []))
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [removing, setRemoving] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const run = async (work: () => Promise<void>) => {
    setBusy(true)
    setProblem(null)
    try {
      await work()
      reload()
    } catch (e) {
      setProblem(message(e))
    } finally {
      setBusy(false)
      if (input.current) input.current.value = ''
    }
  }
  const upload = (file: File | undefined) => {
    if (file) void run(async () => (await cloud()).saveSlideshow(file.name, splitSlides(new Uint8Array(await file.arrayBuffer()))))
  }
  const show = data?.show
  return (
    <Page title="My slideshow" sub="Only you can open this. Other staff cannot see it." actions={data && (
      <>
        <input ref={input} className="sr" type="file" accept=".pdf,.html,application/pdf,text/html" aria-label="Slideshow file" tabIndex={-1} onChange={(e) => upload(e.target.files?.[0])} />
        {show && <button type="button" disabled={busy} onClick={() => setRemoving(true)}>Remove</button>}
        <button type="button" className={show ? '' : 'primary'} disabled={busy} onClick={() => input.current?.click()}>{busy ? 'Saving…' : show ? 'Replace file' : 'Upload file'}</button>
      </>
    )}>
      {(problem ?? error) && <p className="alert" role="alert">{problem ?? error}</p>}
      {removing && (
        <Confirm title="Remove your slideshow?" action="Remove" onCancel={() => setRemoving(false)}
          onConfirm={() => { setRemoving(false); void run(async () => (await cloud()).removeSlideshow()) }}>
          <p>It is deleted from the website. The file on your computer stays.</p>
        </Confirm>
      )}
      {!data && !error && <p className="quiet">Opening your slideshow…</p>}
      {data && !show && <section className="panel card"><h2>No slideshow yet</h2><p>Upload a web page (.html) or a PDF, up to 5 MB. Buttons in a web page keep working. It opens on any device where you are signed in. You need internet to open it.</p></section>}
      {show && (slidesKind(show.file) === 'page'
        ? <DeckFrame key={show.savedAt} html={new TextDecoder().decode(show.file)} />
        : <SlideViewer key={show.savedAt} pdf={show.file} />)}
    </Page>
  )
}

export function SlidesScreen() {
  const { member, chooseSignIn } = useTeam()
  if (member) return <MySlides key={member.email} />
  return <Page title="My slideshow" narrow><section className="panel card"><p>Sign in to see your slideshow.</p><button type="button" onClick={chooseSignIn}>Sign in</button></section></Page>
}
