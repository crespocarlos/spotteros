// The first-run form is a lazy chunk of its own: it is large and shown once (and to edit the answers), so the
// entry leaves it out. The whole build is precached, so it opens offline too.
import { lazyComponent } from '../utils/lazyComponent'
import { Blank } from './Blank'

/** The first-run form, shown once (and to edit the answers). */
export const OnboardingForm = lazyComponent(
  () => import('../components/OnboardingForm').then((m) => m.OnboardingForm),
  () => <Blank />,
)
