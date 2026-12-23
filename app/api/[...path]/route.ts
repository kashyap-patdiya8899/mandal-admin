import { openDb } from '@/server/connect'
import { handlePanel } from '@/server/panel'

async function serve(req: Request, ctx: RouteContext<'/api/[...path]'>): Promise<Response> {
  const { path } = await ctx.params
  let db
  try {
    db = await openDb()
  } catch (e) {
    console.error(e)
    const hint = process.env.NODE_ENV === 'development' ? ' Start the members\' app (npm run dev in mandal-savings) first.' : ''
    return Response.json({ error: `The database is not answering.${hint}` }, { status: 503 })
  }
  return handlePanel(db, req, path.join('/'))
}

export { serve as GET, serve as POST, serve as PUT, serve as PATCH, serve as DELETE }
