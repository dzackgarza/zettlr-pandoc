/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        ServiceProvider
 * CVM-Role:        Class Contract
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     What each provider of the workspace service has. Its
 *                  constructor registers its handlers; the service answers
 *                  no request before each provider booted.
 *
 * END HEADER
 */

export interface ServiceProvider {
  boot(): Promise<void>;
  /** Writes what is unwritten and releases what the provider holds. */
  shutdown(): Promise<void>;
}
