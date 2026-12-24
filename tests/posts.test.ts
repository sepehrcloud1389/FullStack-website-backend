import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

import { buildApp } from '../src/app.js'
import { prisma } from '../src/lib/prisma.js'
import { env } from '../src/config/env.js'
import { PostStatus, UserRole } from '../src/generated/prisma/client.js'

test("public posts listing", async () => {
    const app = buildApp()

    const password = "TestPassword123!"
    const testId = randomUUID()
    const authorEmail = `posts-author-${testId}@example.com`

    let authorId: string | undefined

    try {
        //--------------------------------------------------
        // 1. Create a test AUTHOR account
        // -------------------------------------------------

        const signup = await app.inject({
            method: "POST",
            url: "/api/auth/sign-up/email",
            headers: { origin: env.BETTER_AUTH_URL },
            payload: {
                name: "Posts Test Author",
                email: authorEmail,
                password
            }
        })

        assert.equal(signup.statusCode, 200)

        const author = await prisma.user.update({
            where: { email: authorEmail },
            data: { role: UserRole.AUTHOR },
            select: { id: true }
        })

        authorId = author.id

        // --------------------------------------
        // 2. Create published and draft posts
        // --------------------------------------
        
        const publishedPost = await prisma.post.create({
            data: {
                title: "Published Test Post",
                slug: `published-post-${testId}`,
                excerpt: "This is a published test post.",
                content: "Published post content.",
                status: PostStatus.PUBLISHED,
                publishedAt: new Date("2026-11-20T10:00:00.000Z"),
                authorId: author.id
            }
        })

        const secondPublishedPost = await prisma.post.create({
            data: {
                title: "Another Published Post",
                slug: `another-published-post-${testId}`,
                excerpt: "Another published test post",
                content: "Another published post content",
                status: PostStatus.PUBLISHED,
                publishedAt: new Date("2026-11-21T10:00:00.000Z"),
                authorId: author.id
            }
        })

        const draftPost = await prisma.post.create({
            data: {
                title: "Draf Test Post",
                slug: `draft-post-${testId}`,
                excerpt: "This is a draft.",
                content: "Draft post content",
                status: PostStatus.DRAFT,
                publishedAt: null,
                authorId: author.id
            }
        })

        // -------------------------------------
        // 3. Public visitors can retrive posts
        // -------------------------------------

        const response = await app.inject({
            method: "GET",
            url: "/api/posts"
        })

        assert.equal(response.statusCode, 200)

        const body = response.json()

        assert.ok(Array.isArray(body.posts))

        // Only the two published posts should be returned
        const testPublishedPostIds = body.posts
           .filter((post: { id: string }) => post.id === publishedPost.id || post.id === secondPublishedPost.id).map((post: { id: string }) => post.id)
        assert.equal(testPublishedPostIds.length, 2)
        
        const returnedPostIds = body.posts.map((post: { id: string }) => post.id)

        assert.ok(returnedPostIds.includes(publishedPost.id))
        assert.ok(returnedPostIds.includes(secondPublishedPost.id))

        // Draf posts must never appear in public listing.
        assert.ok(!returnedPostIds.includes(draftPost.id))

        // Every returned post must have PUBLISHED status
        for (const post of body.posts){
            assert.equal(post.status, PostStatus.PUBLISHED)
        }

        // ------------------------------------
        // 4. Verify the public reponse fields
        // ------------------------------------

        const returnedPublishedPost = body.posts.find((post: { id: string }) => post.id === publishedPost.id)
        
        assert.ok(returnedPublishedPost)

        assert.equal(returnedPublishedPost.title, "Published Test Post")

        assert.equal(returnedPublishedPost.slug, `published-post-${testId}`)
        
        assert.equal(returnedPublishedPost.excerpt, "This is a published test post.")


        assert.equal(returnedPublishedPost.authorId, author.id)

        assert.ok(returnedPublishedPost.publishedAt)
    } finally {
        // ---------------------------
        // 5. Clean up test data
        // ---------------------------

        if (authorId) {
            await prisma.post.deleteMany({ where: { authorId }})

            await prisma.user.deleteMany({ where: { email: authorEmail }})

            await app.close()
        }
        await app.close()
    }
})

test("get published post by slug", async () => {
    const app = buildApp()
    
    const password = "TestPassword123!"
    const testId = randomUUID()
    const authorEmail = `post-slug-author-${testId}@example.com`

    let authorId: string | undefined

try {
        //--------------------------------------------------
        // 1. Create a test AUTHOR account
        // -------------------------------------------------

        const signup = await app.inject({
            method: "POST",
            url: "/api/auth/sign-up/email",
            headers: { origin: env.BETTER_AUTH_URL },
            payload: {
                name: "Posts Test Author",
                email: authorEmail,
                password
            }
        })

        assert.equal(signup.statusCode, 200)

        const author = await prisma.user.update({
            where: { email: authorEmail },
            data: { role: UserRole.AUTHOR },
            select: { id: true }
        })

        authorId = author.id

        // --------------------------------------
        // 2. Create published and draft posts
        // --------------------------------------
        
        const publishedPost = await prisma.post.create({
            data: {
                title: "Published Test Post",
                slug: `published-post-${testId}`,
                excerpt: "This is a published test post.",
                content: "Published post content.",
                status: PostStatus.PUBLISHED,
                publishedAt: new Date("2026-11-20T10:00:00.000Z"),
                authorId: author.id
            }
        })

        // -------------------------------------
        // 3. Public visitors can retrive posts
        // -------------------------------------

        const response = await app.inject({
            method: "GET",
            url: `/api/posts/${publishedPost.slug}`
        })

        assert.equal(response.statusCode, 200)

        const body = response.json()

        assert.ok(body.post)
        
        assert.equal(body.post.id, publishedPost.id)
        assert.equal(body.post.title, publishedPost.title)
        assert.equal(body.post.slug, publishedPost.slug)
        assert.equal(body.post.excerpt, publishedPost.excerpt)
        assert.equal(body.post.content, publishedPost.content)
        assert.equal(body.post.status, publishedPost.status)
        assert.equal(body.post.status, PostStatus.PUBLISHED)
        assert.equal(body.post.authorId, author.id)

        assert.ok(body.post.publishedAt)
    } finally {
        if(authorId){ 
            await prisma.post.deleteMany({ where: { authorId } })
            await prisma.user.deleteMany({ where: { id: authorId} })
        }
        
        await app.close()
    }
})

test("post deletion", async () => {
    const app = buildApp()
    const password = "TestPassword123!"
    const testId = randomUUID()

    const authorEmail = `delete-author-${testId}@example.com`
    const otherAuthorEmail = `delete-other-author-${testId}@example.com`
    const memberEmail = `delete-member-${testId}@example.com`
    const adminEmail = `delete-admin-${testId}@example.com`
    let authorId: string | undefined
    let otherAuthorId: string | undefined

    async function createAccount(email: string, name: string) {
        const signup = await app.inject({
            method: "POST",
            url: "/api/auth/sign-up/email",
            headers: { origin: env.BETTER_AUTH_URL },
            payload: { name, email, password }
        })

        assert.equal(signup.statusCode, 200)

        const login = await app.inject({
            method: "POST",
            url: "/api/auth/sign-in/email",
            headers: { origin: env.BETTER_AUTH_URL },
            payload: { email, password }
        })

        assert.equal(login.statusCode, 200)

        const rawCookie = login.headers["set-cookie"]
        assert.ok(rawCookie)

        const cookieHeaders = Array.isArray(rawCookie)
            ? rawCookie
            : rawCookie.split(/,\s*(?=[^;,]+=)/)

        const cookie = cookieHeaders
            .map((value) => value.split(";", 1)[0])
            .join("; ")

        const user = await prisma.user.findUnique({
            where: { email },
            select: { id: true }
        })

        assert.ok(user)

        return { id: user.id, cookie }
    }

    try {
        const author = await createAccount(authorEmail, "Post Deletion Author")
        const otherAuthor = await createAccount(otherAuthorEmail, "Other Post Deletion Author")
        const member = await createAccount(memberEmail, "Post Deletion Member")
        const admin = await createAccount(adminEmail, "Post Deletion Admin")
        authorId = author.id
        otherAuthorId = otherAuthor.id

        await prisma.user.update({
            where: { id: author.id },
            data: { role: UserRole.AUTHOR }
        })
        await prisma.user.update({
            where: { id: otherAuthor.id },
            data: { role: UserRole.AUTHOR }
        })
        await prisma.user.update({
            where: { id: admin.id },
            data: { role: UserRole.ADMIN }
        })

        const ownPost = await prisma.post.create({
            data: {
                title: "Author's Deletable Post",
                slug: `author-deletable-post-${testId}`,
                content: "This post can be deleted by its author.",
                status: PostStatus.PUBLISHED,
                publishedAt: new Date(),
                authorId: author.id
            }
        })

        const otherPost = await prisma.post.create({
            data: {
                title: "Admin Deletable Post",
                slug: `admin-deletable-post-${testId}`,
                content: "This post can be deleted by an admin.",
                status: PostStatus.DRAFT,
                authorId: otherAuthor.id
            }
        })

        const anonymousRequest = await app.inject({
            method: "DELETE",
            url: `/api/posts/${ownPost.slug}`
        })
        assert.equal(anonymousRequest.statusCode, 401)

        const memberRequest = await app.inject({
            method: "DELETE",
            url: `/api/posts/${ownPost.slug}`,
            headers: { cookie: member.cookie }
        })
        assert.equal(memberRequest.statusCode, 403)

        const wrongAuthorRequest = await app.inject({
            method: "DELETE",
            url: `/api/posts/${otherPost.slug}`,
            headers: { cookie: author.cookie }
        })
        assert.equal(wrongAuthorRequest.statusCode, 403)

        const ownerRequest = await app.inject({
            method: "DELETE",
            url: `/api/posts/${ownPost.slug}`,
            headers: { cookie: author.cookie }
        })
        assert.equal(ownerRequest.statusCode, 200)
        assert.equal(ownerRequest.json().post.id, ownPost.id)

        const deletedPost = await prisma.post.findUnique({
            where: { id: ownPost.id }
        })
        assert.equal(deletedPost, null)

        const adminRequest = await app.inject({
            method: "DELETE",
            url: `/api/posts/${otherPost.slug}`,
            headers: { cookie: admin.cookie }
        })
        assert.equal(adminRequest.statusCode, 200)
        assert.equal(adminRequest.json().post.id, otherPost.id)

        const missingRequest = await app.inject({
            method: "DELETE",
            url: `/api/posts/missing-post-${testId}`,
            headers: { cookie: admin.cookie }
        })
        assert.equal(missingRequest.statusCode, 404)
    } finally {
        const authorIds = [authorId, otherAuthorId].filter(
            (id): id is string => id !== undefined
        )

        if (authorIds.length > 0) {
            await prisma.post.deleteMany({
                where: { authorId: { in: authorIds } }
            })
        }

        await prisma.user.deleteMany({
            where: {
                email: {
                    in: [authorEmail, otherAuthorEmail, memberEmail, adminEmail]
                }
            }
        })

        await app.close()
    }
})
