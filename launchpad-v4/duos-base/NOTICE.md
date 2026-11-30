# Notice

The contracts in `contracts/src` and their tests in `contracts/test` are a fork of the Duos launchpad's contracts
(https://duos.finance, source published at https://duos.finance/code/), released by their authors under the MIT
license, as each file's `SPDX-License-Identifier: MIT` line states. The changes made here for a launchpad on Base are
recorded in this repository's history.

    MIT License

    Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
    documentation files (the "Software"), to deal in the Software without restriction, including without limitation
    the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to
    permit persons to whom the Software is furnished to do so, subject to the following conditions:

    The above copyright notice and this permission notice shall be included in all copies or substantial portions of
    the Software.

    THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
    WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
    COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
    OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

The libraries under `contracts/lib` (forge-std, Uniswap v4-core and v4-periphery, OpenZeppelin, solmate) keep their
own licenses. They are not committed here: they are restored from the published source archive
(`duos-source.zip`, its `duos/contracts/lib` folder) before a build.
