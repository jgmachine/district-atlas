# 0011. A public platform and private district packs

Status: accepted (2026-12-04)

## Context

District Atlas was built for one district, with that district's name, data and logos
spread through the code and the repository. Other districts want to use it, the author
wants to publish the code, and the first district's logos, staff notes and (later)
internal data must not be published with it.

## Decision

Split the repository in two.

- **Platform**: public, MIT. No district's data, logos or name in its code.
- **District pack**: one per district, private by default. Settings in `district.json`,
  the pipeline's inputs and outputs, map archives, logos, and the district's notes. The
  platform reads it from `./district`.

A pack pins the platform version it is built with (`platform.ref`). Its workflow and
Dockerfile fetch the platform at that version and place the pack inside it.

## Reasoning

- **One folder, no switches.** The platform always reads `./district`. There is no
  environment variable or build flag to get wrong; a pack is either there or it is not.
- **Two repositories rather than a fork per district.** Forks invite districts to edit
  platform code to change content, and then they cannot take updates. With a pack, the
  only way to change content is to change the pack.
- **Private by default.** Most of a pack is public information, but logos are the
  district's marks and notes can name staff. Nothing forces a pack to be private; it is
  the safe starting point.
- **California first.** The pipeline is driven by the CDE directory, so a California
  district needs little more than its district code. Other states need another source
  adapter (NCES would be the natural one); the pack layout does not assume California
  beyond `state` and `cdCode`.
- **An agent prompt, not a wizard.** The hand work is reading a district's website and
  recording facilities with their sources. A written prompt with the project's rules does
  that well and leaves an auditable trail in the pack's history.

## Trade-offs

- The platform cannot build, or run its browser tests, without a pack. Its own tests
  currently assume the first district's pack is present; a small public sample pack is
  the missing piece (see the roadmap).
- Two repositories to keep in step. `platform.ref` and the `check` task make a mismatch
  fail loudly rather than quietly.
- The platform's history could not be published as it was, because it contained the first
  district's content. The public repository starts from a clean export.
