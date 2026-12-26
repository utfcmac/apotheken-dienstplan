package de.apothekendienstplan.app.data

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import java.io.File
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** Ablage fuer Anmeldung und Plan. */
interface Vault {
    fun read(name: String): String?
    fun write(name: String, text: String)
    fun remove(name: String)
    fun clear()

    companion object {
        const val SESSION = "session"
        const val PLAN = "plan"
        const val ABSENCES = "abwesenheiten"
        const val PUSH = "push"
        /** Die Frage nach Benachrichtigungen wurde weggetippt. */
        const val PUSH_LATER = "push-spaeter"
    }
}

inline fun <reified T> Vault.load(name: String): T? = read(name)?.let { runCatching { AppJson.decodeFromString<T>(it) }.getOrNull() }

/**
 * Verschluesselt mit einem Schluessel im Android-Keystore, der das Geraet nicht
 * verlassen kann. Laesst sich etwas nicht mehr lesen, gilt es als nicht vorhanden:
 * dann meldet man sich neu an.
 */
class KeystoreVault(context: Context) : Vault {
    private val directory = File(context.noBackupFilesDir, "vault")

    override fun read(name: String): String? = runCatching {
        val data = AtomicFile(File(directory, name)).readFully()
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, data, 0, IV))
        cipher.updateAAD(name.toByteArray())
        String(cipher.doFinal(data, IV, data.size - IV))
    }.getOrNull()

    override fun write(name: String, text: String) {
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, key())
        cipher.updateAAD(name.toByteArray())
        directory.mkdirs()
        val file = AtomicFile(File(directory, name))
        val stream = file.startWrite()
        try {
            stream.write(cipher.iv + cipher.doFinal(text.toByteArray()))
            file.finishWrite(stream)
        } catch (error: Exception) {
            file.failWrite(stream)
            throw error
        }
    }

    override fun remove(name: String) {
        AtomicFile(File(directory, name)).delete()
    }

    override fun clear() {
        directory.deleteRecursively()
    }

    private fun key(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (store.getKey(ALIAS, null) as? SecretKey)?.let { return it }
        val spec = KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build()
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply { init(spec) }.generateKey()
    }

    private companion object {
        const val ALIAS = "dienstplan"
        const val TRANSFORMATION = "AES/GCM/NoPadding"
        const val IV = 12
    }
}
